# Butterfly upper and underside patterns

Board task: `6b31c7a4-0e61-47e7-85ac-f4d301334cf3`.

The operator requested accurate upper and underside markings on 2026-11-29 and explicitly retained the existing relative sizes. `BASE_SIZE`, `WING` and all thirteen species' size factors stay unchanged. This work concerns the existing procedural models' diagnostic markings; their shared outline families, rigid wing hinges and omitted body appendages remain outside this task.

## Rendering contract

`Species` carries its upper pattern and a required `underside` pattern. Each paints the same fore/hind outlines. `WingSurface` selects the surface for an inspection canvas. The collection thumbnails show the upper pattern.

Each hinge has two meshes sharing one plane geometry, with opposite face culling and cached materials. The plane's +pi/2 rotation points its front normal down, so the upper material is `BackSide`, and the lower is `FrontSide`. Three.js accounts for the left mount's negative determinant. There is no offset, additional wing hinge or double-sided upper material. Rendering from above and below tests that assignment on both mirrored sides. The underside is matte; the existing upper iridescence approximation remains for morpho and birdwing.

The colors and placement coordinates are art parameters fitted to the diagnostic references below, not spectrophotometric samples or exact reproductions of a photographed individual. A species with sexual or seasonal differences uses one stated representative form. The mottled hindwings use deterministic broken marks; these do not purport to reproduce a particular specimen's scales.

## Species references and diagnostic features

| Model / representative | Upper | Lower | Evidence |
| --- | --- | --- | --- |
| Monarch, *Danaus plexippus* | Orange panels, dark veins and white-spotted black borders | Paler tan-orange hindwing, retained veins and border spots | [USFWS species account and photographs](https://www.fws.gov/species/monarch-danaus-plexippus) |
| Cabbage white, female *Pieris rapae* | White, black forewing tip, two dark forewing spots | Yellow-green hindwing, dark forewing spots | [BAMONA identification](https://www.butterfliesandmoths.org/species/Pieris-rapae) |
| Painted lady, *Vanessa cardui* | Orange-brown, black patches and white forewing marks; five dark hindwing spots | Brown mottling with pale network and four small hindwing eyespots | [Missouri Department of Conservation](https://mdc.mo.gov/discover-nature/field-guide/painted-lady), [BAMONA](https://www.butterfliesandmoths.org/species/Vanessa-cardui) |
| Red admiral, *Vanessa atalanta* | Black with red forewing band and hindwing margin; white apical spots | Mottled hindwing; forewing retains red with white and blue marks | [Missouri Department of Conservation](https://mdc.mo.gov/discover-nature/field-guide/red-admiral) |
| Eastern tiger swallowtail, yellow form *Papilio glaucus* | Yellow with four dark forewing bars and dark hindwing band | Paler yellow with dark bars and orange/blue hindwing marks | [BAMONA](https://www.butterfliesandmoths.org/species/Papilio-glaucus) |
| Common buckeye, tan underside form *Junonia coenia* | Two forewing eyespots, larger at pale band end; two hindwing eyespots | Forewing eyespots retained; hindwing tan with much smaller spots | [Alabama Butterfly Atlas diagnostic plate, p. 2](https://alabama.butterflyatlas.usf.edu/static/documents/butterfly-id/aba-id-common-buckeye-20200420.pdf) |
| Zebra longwing, *Heliconius charithonia* | Black with pale yellow bands | Paler ground with red basal spots, same band layout | [Florida Museum](https://www.floridamuseum.ufl.edu/wildflowers/butterfly/zebra-longwing-heliconian/) |
| Blue morpho, *Morpho peleides* reference | Blue field, dark border, pale forewing apical marks | Brown ground and ringed eyespots on both wings | [UF/IFAS IN1101, adult description and Figures 1–2](https://ask.ifas.ufl.edu/en/publication/IN1101) |
| Clouded sulphur, male *Colias philodice* | Yellow, solid dark border, dark forewing cell spot | Yellow-green; paired silver hindwing spots with pink-brown rings, small submarginal dots | [BAMONA identification](https://www.butterfliesandmoths.org/species/Colias-philodice) |
| Gulf fritillary, *Agraulis vanillae* | Orange with dark markings | Brown with dark-rimmed pale silver patches | [Florida Museum](https://www.floridamuseum.ufl.edu/wildflowers/butterfly/gulf-fritillary/) |
| Mourning cloak, *Nymphalis antiopa* | Maroon-brown field, blue submarginal row **inside** yellow outer border | Dark mottled field and paler border, no upper blue row | [Missouri Department of Conservation](https://mdc.mo.gov/discover-nature/field-guide/mourning-cloak) |
| Malachite, *Siproeta stelenes* | Dark brown with green windows | Same windows on paler orange-brown ground | [Florida Museum](https://www.floridamuseum.ufl.edu/wildflowers/butterfly/malachite/) |
| Rajah Brooke's birdwing, male *Trogonoptera brookiana* | Seven green tooth-shaped forewing areas and a broad green hindwing field | Mainly dark brown, radiating blue marks and small white/green hindwing patches | [Wilts et al. 2016, Results and Figure 1](https://pmc.ncbi.nlm.nih.gov/articles/PMC4983073/) |

## Verification

The first regression commit renders the real morpho from above and below and counts its large blue fields separately on both mirrored wings; it also checks the buckeye's two separated forewing eyespots. These tests precede the implementation. Fleet runs and coverage are recorded on the task under the [required validation contract](trees.md#tests); record targeted mutation results when that optional diagnostic is run. The atlas is inspected visually against the references, independently of whether the software tests pass. Tests establish the implemented diagnostic properties, not complete biological or photometric fidelity.
