/**
 * Linear HDR post-processing pipeline inspired by slime's FramePipeline: renders the scene into
 * EffectComposer's default HalfFloatType ping-pong targets, extracts only over-1.0 emissive radiance
 * through UnrealBloomPass (threshold = 1.0) so lit terrain and bark stay sharp while glowing
 * centipede highlights halo cleanly, and finishes with a single OutputPass ACESFilmic + sRGB pass.
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { composerSamples } from "./render-budget.js";
import { NIGHT_BLOOM } from "./sky-cycle.js";

/** Selective HDR bloom threshold: standard lit surfaces stay <= 1.0; glowing highlights exceed 1.0. */
export const BLOOM_THRESHOLD = 1.0;
export const BLOOM_RADIUS = 0.45;

export class FramePipeline {
  readonly composer: EffectComposer;
  private readonly scenePass: RenderPass;
  readonly bloom: UnrealBloomPass;
  private readonly output = new OutputPass();

  /**
   * Allocate linear HalfFloatType composer targets and selective HDR bloom passes without taking
   * ownership of the injected WebGLRenderer.
   *
   * Args:
   *   renderer (THREE.WebGLRenderer): configured game renderer.
   *   scene (THREE.Scene): scene drawn into the linear HDR target.
   *   camera (THREE.Camera): active perspective camera.
   */
  constructor(private readonly renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    this.composer = new EffectComposer(renderer);
    const size = renderer.getSize(new THREE.Vector2());
    const samples = composerSamples(size.x, size.y);
    this.composer.renderTarget1.samples = samples;
    this.composer.renderTarget2.samples = samples;
    this.scenePass = new RenderPass(scene, camera);
    const bloomSize = new THREE.Vector2(Math.max(1, Math.floor(size.x * 0.5)), Math.max(1, Math.floor(size.y * 0.5)));
    this.bloom = new UnrealBloomPass(bloomSize, NIGHT_BLOOM, BLOOM_RADIUS, BLOOM_THRESHOLD);
    this.composer.addPass(this.scenePass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
  }

  /** Set the bloom intensity for the current dusk-to-night phase. */
  setBloom(strength: number): void {
    this.bloom.strength = strength;
  }

  /** Resize the renderer and every composer attachment together, keeping bloom at half resolution. */
  resize(width: number, height: number, pixelRatio: number): void {
    const samples = composerSamples(width, height);
    this.composer.renderTarget1.samples = samples;
    this.composer.renderTarget2.samples = samples;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
    this.bloom.setSize(Math.max(1, Math.floor(width * pixelRatio * 0.5)), Math.max(1, Math.floor(height * pixelRatio * 0.5)));
  }

  /** Draw scene radiance, spread over-threshold emissive light, and tone-map once to sRGB. */
  render(): void {
    // Accumulate full-frame draw calls and triangles across RenderPass, bloom mips, and OutputPass
    // so renderer.info.render reflects the complete frame instead of only OutputPass's final quad.
    this.renderer.info.autoReset = false;
    this.renderer.info.reset();
    try {
      this.composer.render(0);
    } finally {
      this.renderer.info.autoReset = true;
    }
  }

  /** Release composer targets and every pass (including r160's omitted materialHighPassFilter). */
  dispose(): void {
    this.scenePass.dispose();
    this.bloom.materialHighPassFilter.dispose();
    this.bloom.dispose();
    this.output.dispose();
    this.composer.dispose();
  }
}
