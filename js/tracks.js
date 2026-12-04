// Structured circuit definitions for CNIMUN Racing.
// Both tracks are closed Catmull-Rom circuits ~2,200–2,500 units long,
// targeting ~35–50 s per lap at ~68 u/s top speed.

export const TRACKS = [
    {
        id: 'daylight_gp',
        name: 'Emerald Valley GP',
        subtitle: 'Classic Sunlit Circuit',
        trackHalfWidth: 8.8,    // 17.6 units wide
        kerbWidth: 1.3,
        wallThickness: 1.1,
        wallHeight: 1.35,
        numSamples: 900,
        numCheckpoints: 18,
        theme: {
            skyTop: '#3b82f6',
            skyHorizon: '#bae6fd',
            fogColor: '#a7d8f0',
            fogDensity: 0.0014,
            groundColor: '#2d7a2d',
            groundAccent: '#256825',
            asphaltColor: '#363940',
            sunColor: 0xfff6e3,
            sunIntensity: 1.25,
            hemiSky: 0x9bd2f5,
            hemiGround: 0x2c6b2c,
            ambientColor: 0x404856,
            ambientIntensity: 0.4,
            hillColor: 0x235a2a,
        },
        // Long main straight -> fast sweeper -> chicane -> hairpin -> S-bend -> wide final corner
        controlPoints: [
            [   0,   0,   -60], // Start / main straight entry
            [   0,   0,   120], // End of main straight
            [ -35,   0,   250], // Fast sweeper entry
            [-140,   0,   310], // Fast sweeper apex
            [-260,   0,   280], // Chicane approach
            [-300,   0,   205], // Chicane left
            [-365,   0,   175], // Chicane right
            [-415,   0,    90], // Back straight start
            [-410,   0,   -60], // Back straight end -> hairpin braking
            [-345,   0,  -150], // Hairpin apex
            [-260,   0,   -95], // Hairpin exit
            [-220,   0,    20], // S-bend 1
            [-155,   0,    55], // S-bend 2
            [-125,   0,   -55], // S-bend 3
            [-145,   0,  -185], // Technical north curve
            [ -55,   0,  -255], // Wide final corner entry
            [  55,   0,  -230], // Wide final corner apex
            [  60,   0,  -140], // Final straightaway onto grid
        ],
        // Fractional spline positions t in [0..1) for boost pads
        boostPads: [
            { t: 0.045, lateral:  0.0 },  // Main straight launch boost
            { t: 0.395, lateral: -2.2 },  // Back straight boost
            { t: 0.875, lateral:  2.0 },  // Final corner exit boost
        ],
        // Item boxes (Stretch Part 9, active on track)
        itemRows: [0.16, 0.56, 0.78],
        scenery: {
            treeCount: 160,
            spreadRadius: 560,
            centerOffset: [-175, 25],
        },
    },
    {
        id: 'sunset_canyon',
        name: 'Sunset Canyon Speedway',
        subtitle: 'Golden Hour Technical Loop',
        trackHalfWidth: 8.6,
        kerbWidth: 1.3,
        wallThickness: 1.1,
        wallHeight: 1.35,
        numSamples: 900,
        numCheckpoints: 18,
        theme: {
            skyTop: '#1e1b4b',
            skyHorizon: '#fb923c',
            fogColor: '#e08b67',
            fogDensity: 0.0015,
            groundColor: '#5c4d2e',
            groundAccent: '#4a3d23',
            asphaltColor: '#32323a',
            sunColor: 0xffb370,
            sunIntensity: 1.3,
            hemiSky: 0xffb076,
            hemiGround: 0x3b2f21,
            ambientColor: 0x523b44,
            ambientIntensity: 0.45,
            hillColor: 0x45312b,
        },
        controlPoints: [
            [   0,   0,   -60],
            [   0,   0,   125], // Long main drag straight
            [  65,   0,   225], // Wide right sweeper
            [ 172,   0,   238],
            [ 255,   0,   164], // Double-apex loop
            [ 238,   0,    52],
            [ 138,   0,    22], // Tight infield chicane
            [ 112,   0,   -65],
            [ 208,   0,  -130], // Canyon hairpin
            [ 186,   0,  -228],
            [  74,   0,  -242], // High-speed S-bend
            [ -18,   0,  -164],
            [-112,   0,  -198],
            [-186,   0,  -125], // West sweeper
            [-152,   0,   -22],
            [ -74,   0,   -35],
            [ -48,   0,  -118],
            [  -6,   0,  -110],
        ],
        boostPads: [
            { t: 0.055, lateral:  0.0 },
            { t: 0.475, lateral:  1.8 },
            { t: 0.785, lateral: -1.8 },
        ],
        itemRows: [0.18, 0.54, 0.84],
        scenery: {
            treeCount: 120,
            spreadRadius: 560,
            centerOffset: [40, -10],
        },
    },
];

export function getTrackById(id) {
    return TRACKS.find(t => t.id === id) || TRACKS[0];
}
