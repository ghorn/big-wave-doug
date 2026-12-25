# Surface foam from the mixed column

On a break, `?bulk` tracks a moving gas column. `?bulk&ventRafts=0` keeps the same gas physics but restores the older tracer source proportional to impact mixing energy. The ordinary game uses that older path. Neither option feeds optical foam density into board forces.

For a dilute population of spheres the ratio of total projected disk area to total gas volume is 3/(4 R32), where R32 is the third moment of the radius distribution divided by the second. [Deane & Stokes, Nature 418 (2002)](https://doi.org/10.1038/nature00967) report number density slopes near −3/2 and −10/3 either side of a roughly 1 mm radius transition. Integrating the two powers in millimetres, joined continuously at 1, gives

    I(n) = (1 − 0.1^(n−1/2))/(n−1/2) + (10^(n−7/3) − 1)/(n−7/3)
    R32 = I(3)/I(2) mm ≈ 2.601 mm

The 0.1–10 mm range is an illustrative truncation. Limiting the largest radius to 5 mm increases estimated area by about 50%. The spectrum at bursting need not match the one at entrainment.

We transfer G × 0.90/s times that ratio to the lower free surface, correcting for the local face slope and tapering out at the fold. G is gas volume per horizontal area in the solver. This is a rate estimate at the tracer tick, excluding pressure caps, edge loss and instantaneous spill. The projection assumes small along-crest slope and omits small-scale wrinkles. A 1.6 s optical lifetime and the existing saturating coverage map stand in for collapse, spreading and overlap. The delayed eddy contribution remains independent. Neither absolute reflectance nor vent rate has been measured for these breaks.

Run `node checks/bubble-rafts.mjs` for the independent flux check. `checks/foam-shader.cjs` exercises both default and bulk GPU paths against CPU.
