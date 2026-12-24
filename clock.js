// Shared rider clock. Rendering, water substeps and particle updates have
// their own rates. Durations converted to ticks must use the input clock.
export const simulationHz=120;
export const fixedStep=1/simulationHz;
