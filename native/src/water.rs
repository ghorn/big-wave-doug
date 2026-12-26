// Fixed-size staging buffers for one rendered patch. Keep historical fields
// in the owning replay. Arithmetic follows the game's f64 simulation with
// f32 storage between steps, including each deposit into a cell.
use crate::math::{mix, smooth};
use crate::{ceil, exp, floor, sqrt};
const W: usize = 256;
const H: usize = 192;
pub(crate) const FOAM_LEN: usize = W * H * 4;
const STRIDE: usize = W * 4;
const S: f64 = 4.0;
use crate::eddies::MAX_EDDIES;

#[repr(C)]
struct Foam {
    velocity: [f32; FOAM_LEN],
    field: [[f32; FOAM_LEN]; 2],
    pixels: [u8; FOAM_LEN],
    eddies: [f32; 8 * MAX_EDDIES],
    mean: [f32; H],
    fade: [f64; W + H],
    plume: [[f32; W * H]; 2],
}
static mut FOAM: Foam = Foam {
    velocity: [0.; FOAM_LEN],
    field: [[0.; FOAM_LEN]; 2],
    pixels: [0; FOAM_LEN],
    eddies: [0.; 8 * MAX_EDDIES],
    mean: [0.; H],
    fade: [0.; W + H],
    plume: [[0.; W * H]; 2],
};
#[no_mangle]
pub extern "C" fn foam_ptr() -> *mut u8 {
    core::ptr::addr_of_mut!(FOAM).cast()
}

// Four interleaved channels per cell. The foam grid is X-major within
// each row, while the jet pressure grid is Z-major.
#[inline(always)]
pub(crate) fn bilinear(buf: &[f32], i: usize, row: usize, x: f64, y: f64) -> f64 {
    let line = |k: usize| mix(buf[k] as f64, buf[k + 4] as f64, x);
    mix(line(i), line(i + row), y)
}

// Spray reads the velocity pair and the mesh reads displacement. They
// must use the same angle chart and the same border interpolation rule.
#[inline]
pub(crate) fn sample_foam<const C: usize>(
    data: &[f32], offset: f64, d: f64, a: f64, channels: [usize; C],
) -> [f64; C] {
    let x = (d - offset) * S;
    let y = (a * 7. + 10.) * S;
    if data.is_empty() || x < 1. || x >= (W - 2) as f64 || y < 1. || y >= (H - 2) as f64 {
        return [0.; C];
    }
    let (i, j) = (x as usize, y as usize);
    let start = 4 * (i + j * W);
    channels.map(|c| bilinear(data, start + c, STRIDE, x - i as f64, y - j as f64))
}

pub(crate) const NZ: usize = 49;
pub(crate) const LAYER_DX: f64 = 1.25;
#[inline]
pub(crate) fn layer_row(z: f64) -> f64 {
    (z + 12.5) / 0.625
}
#[inline]
pub(crate) fn layer_weight(a: f64) -> f64 {
    1. - smooth((a - 0.75) / 0.85)
}

// The impact solver uses metres forward from the trough. Surface
// tracers use a 7 m/rad chart wrapping the face. Reproject the lower
// branch at every X, selecting the exact same two time slices as the
// mesh. No visual state is fed back into the physical grid.
const ROWS: usize = 85; // a < 1.6 rad
type Streaks = [[f32; 3]; W * ROWS];
static mut STREAKS: Streaks = [[0.; 3]; W * ROWS];

// Snapshot G at the same two times and moving grid origins as the bore.
// Staging stays separate from the hydrodynamic solver and replay history.
static mut VENT_GAS: [[f32; N]; 2] = [[0.; N]; 2];
static mut USE_VENT: bool = false;
#[no_mangle]
pub extern "C" fn gas_slices(active: bool) -> *mut f32 {
    unsafe { USE_VENT = active; }
    core::ptr::addr_of_mut!(VENT_GAS).cast()
}
#[no_mangle]
pub extern "C" fn gas_rows() -> usize { ROWS }

// Projected area per m³ of gas. The two-slope spectrum, observed
// radius range and sensitivity are documented in checks/bubble-light.md.
const R32: f64 = 0.002601347964142366;
const VENT_AREA: f64 = 0.75 * GAS_VENT_RATE / R32;
type Span = (usize, usize);
const EMPTY_SPAN: Span = (W, 0);
fn impact_drift(out: &mut Streaks, offset: f64, nx: usize, left_a: i32, left_b: i32, t: f64) -> Span {
    let mut footprint = EMPTY_SPAN;
    let wave = crate::shape::render_frame();
    let grid = unsafe { &*core::ptr::addr_of!(WATER) };
    let vent = unsafe { USE_VENT };
    let gas = unsafe { &*core::ptr::addr_of!(VENT_GAS) };
    out.fill([0.; 3]);
    let mut chart = [(0., 0., 0., 0.); ROWS];
    for (j, q) in chart.iter_mut().enumerate() {
        let angle = (j as f64 / S - 10.) / 7.;
        *q = (
            angle,
            crate::sin(angle),
            crate::cos(angle),
            layer_weight(angle),
        );
    }
    for i in 0..W {
        let x = offset + i as f64 / S - wave.pocket;
        let u = (wave.travel + x) / LAYER_DX;
        let ix = floor(u);
        let a = ix as i32 - left_a;
        let b = ix as i32 - left_b;
        // Collapse the time and X interpolation once per column.
        let mut layer = [[0.; 3]; NZ];
        let mut active = false;
        for (index, base, weight) in [(a, 0, 1. - t), (b, 4 * N, t)] {
            if index < 0 || index + 1 >= nx as i32 || weight <= 0. {
                continue;
            }
            let k = base + 4 * NZ * index as usize;
            for j in 0..NZ {
                for n in 0..3 {
                    let p = k + 4 * j + n + 1;
                    // The third channel is either the old mixing proxy or
                    // the measured (in the solver) gas depth, never both.
                    let (l, r) = if vent && n == 2 {
                        let g = &gas[usize::from(base != 0)];
                        let cell = index as usize * NZ + j;
                        (g[cell] as f64, g[cell + NZ] as f64)
                    } else {
                        (grid[p] as f64, grid[p + 4 * NZ] as f64)
                    };
                    layer[j][n] += weight * (l + (u - ix) * (r - l));
                    active |= l.abs() > 1e-7 || r.abs() > 1e-7;
                }
            }
        }
        if !active {
            continue;
        }
        footprint.0 = footprint.0.min(i);
        footprint.1 = i + 1;
        let r = wave.section(x, false).0;
        let mut last = 0.;
        for j in 0..ROWS {
            let (angle, sine, cosine, weight) = chart[j];
            let z = if angle < 0. {
                r.flat_run(angle)
            } else {
                -r.run(angle, sine, cosine)
            };
            let q = layer_row(z);
            let l = q as usize;
            // The chart folds over the crest. Project only the receiving
            // side. Limit the metric near the vertical tangent where a
            // depth-averaged horizontal characteristic is undefined.
            let metric = if j == 0 { 8. / 7. } else { (last - z) * S };
            last = z;
            if q < 0. || l >= NZ - 1 || metric <= 0. {
                continue;
            }
            let field = |n: usize| {
                weight * (layer[l][n] + (q - l as f64) * (layer[l + 1][n] - layer[l][n]))
            };
            out[j * W + i] = [
                field(0) as f32,
                (-field(1) / metric.max(0.65)) as f32,
                if vent {
                    // Equivalent gas thickness per horizontal area times
                    // escape rate. Project onto one metre of chart arc.
                    // The X direction and the substrate are locally flat.
                    let rise = if angle > 0. { r.h * sine / 7. } else { 0. };
                    let projected = metric / sqrt(metric * metric + rise * rise);
                    (field(2) * VENT_AREA * projected) as f32
                } else { field(2) as f32 },
            ];
        }
    }
    footprint
}

fn deposit(
    n: usize,
    f: f64,
    developed: f64,
    offset: f64,
    nx: usize,
    left_a: i32,
    left_b: i32,
    t: f64,
    mut footprint: Option<&mut [Span; H]>,
) {
    let streaks = unsafe { &mut *core::ptr::addr_of_mut!(STREAKS) };
    if nx != 0 {
        let span = impact_drift(streaks, offset, nx, left_a, left_b, t);
        if let Some(rows) = footprint.as_deref_mut() { rows[..ROWS].fill(span); }
    }
    let a = unsafe { &mut *core::ptr::addr_of_mut!(FOAM) };
    let v = &mut a.velocity;
    v.fill(0.);
    let h = 1. - f;
    let eddies = &a.eddies[..8 * n];
    // At zero development every finite vortex has zero circulation.
    // The deposits leave the just-cleared velocity field at positive
    // zero. Check the inputs before skipping the whole deposition pass.
    let calm = developed == 0.
        && offset.is_finite()
        && (0.0..=1.0).contains(&f)
        && eddies
            .chunks_exact(8)
            .all(|e| e[2] > 0. && e[6] > 0. && e.iter().all(|x| x.is_finite()));
    if calm {
        return;
    }
    let mut x_profile = [(0., 0.); W];
    let (velocity_cells, _) = v.as_chunks_mut::<4>();
    for e in eddies.chunks_exact(8) {
        let lerp = |j: usize| h * e[j] as f64 + f * e[j + 4] as f64;
        let r2 = lerp(2);
        let g = lerp(3) * developed;
        let r = 3. * sqrt(r2);
        let ix = (lerp(0) - offset) * S;
        let iy = (lerp(1) + 10.) * S;
        let lo = ceil(ix - r * S) as usize;
        let hi = (floor(ix + r * S) as usize).min(W - 1);
        let top = ceil(iy - r * S) as usize;
        let bottom = (floor(iy + r * S) as usize).min(H - 1);
        if lo > hi || top > bottom {
            continue;
        }
        let profile = &mut x_profile[lo..=hi];
        for (i, pair) in profile.iter_mut().enumerate() {
            let x = ((lo + i) as f64 - ix) / S;
            *pair = (x, x * x);
        }
        for j in top..=bottom {
            if let Some(rows) = footprint.as_deref_mut() {
                rows[j].0 = rows[j].0.min(lo);
                rows[j].1 = rows[j].1.max(hi + 1);
            }
            let y = (j as f64 - iy) / S;
            let y2 = y * y;
            let row = &mut velocity_cells[j * W + lo..=j * W + hi];
            for (cell, &(x, x2)) in row.iter_mut().zip(profile.iter()) {
                let d = x2 + y2;
                if d > 9. * r2 {
                    continue;
                }
                let w = crate::eddies::spin(g, r2, d);
                let energy = w * w * r2;
                cell[0] = (cell[0] as f64 - w * y) as f32;
                cell[1] = (cell[1] as f64 + w * x) as f32;
                cell[2] = (cell[2] as f64 + energy) as f32;
                cell[3] = (cell[3] as f64 + energy * (1.65 * d / r2 - 1.)) as f32;
            }
        }
    }
}

// Rendering needs pressure and independent particle flow on the CPU.
// Stream the net velocity and bubble source together with that exact
// pressure for the WebGL advection pass. No mesh reads channels 0-2.
// Expansion records every support with the same bounds as deposition.
// Outside their union there is neither head nor drift, so the forcing
// and any active vent upload entries are exactly zero.
#[no_mangle]
pub extern "C" fn foam_forcing(
    dest: usize,
    n: usize,
    f: f64,
    developed: f64,
    offset: f64,
    nx: usize,
    left_a: i32,
    left_b: i32,
    t: f64,
) {
    let mut footprint = [EMPTY_SPAN; H];
    deposit(n, f, developed, offset, nx, left_a, left_b, t, Some(&mut footprint));
    let a = unsafe { &mut *core::ptr::addr_of_mut!(FOAM) };
    let streaks = unsafe { &*core::ptr::addr_of!(STREAKS) };
    let far = [[0.; 3]; W];
    let vent = unsafe { USE_VENT };
    let fields = &mut a.field[dest];
    for (j, (start, stop)) in footprint.into_iter().enumerate() {
        let row = fields[4 * j * W..4 * (j + 1) * W].as_chunks_mut::<4>().0;
        let empty = start >= stop;
        let start = if empty { W } else { start };
        let stop = if empty { W } else { stop };
        row[..start].fill([0.; 4]);
        row[stop..].fill([0.; 4]);
        if vent && j < ROWS {
            let area = &mut a.plume[dest][j * W..(j + 1) * W];
            area[..start].fill(0.);
            area[stop..].fill(0.);
        }
        if empty { continue; }
        let drift = if nx != 0 && j < ROWS {
            &streaks[j * W..(j + 1) * W]
        } else {
            &far
        };
        let fade_y = a.fade[W + j];
        let velocity = a.velocity[4 * j * W..4 * (j + 1) * W].as_chunks::<4>().0;
        for (i, &[ix, iy, energy]) in drift.iter().enumerate().take(stop).skip(start) {
            let [pu, pw, turbulent, head] = velocity[i];
            // On GPU the reservoir history lives in ping-pong textures.
            // Its unused host buffer stages direct surface area per second.
            if vent && j < ROWS { a.plume[dest][j * W + i] = energy; }
            let source = bubble_source(turbulent, if vent { 0. } else { energy });
            row[i] = [pu + ix, pw + iy, source as f32, elevation(a.fade[i] * fade_y, head)];
        }
    }
}

#[inline(always)]
fn bubble_source(turbulent:f32, energy:f32) -> f64 {
    0.52 * (turbulent as f64 - 0.085).max(0.) + 0.85 * energy as f64
}
#[inline(always)]
fn elevation(edge:f64, head:f32) -> f32 {
    let pressure = head as f64 / (2. * 9.81);
    (edge * pressure / (1. + pressure.abs() * 4.5)) as f32
}

#[no_mangle]
pub extern "C" fn foam_step(
    dest: usize,
    n: usize,
    f: f64,
    developed: f64,
    offset: f64,
    dx: f64,
    dt: f64,
    init: bool,
    nx: usize,
    left_a: i32,
    left_b: i32,
    t: f64,
) {
    deposit(n, f, developed, offset, nx, left_a, left_b, t, None);
    let a = unsafe { &mut *core::ptr::addr_of_mut!(FOAM) };
    let streaks = unsafe { &*core::ptr::addr_of!(STREAKS) };
    let (velocity_cells, _) = a.velocity.as_chunks::<4>();
    let (front, back) = a.field.split_at_mut(1);
    let (next, prev) = if dest == 0 {
        (&mut front[0], &back[0])
    } else {
        (&mut back[0], &front[0])
    };
    let (front, back) = a.plume.split_at_mut(1);
    let (below, old) = if dest == 0 {
        (&mut front[0], &back[0])
    } else {
        (&mut back[0], &front[0])
    };
    // Entrain below the interface, then vent into visible rafts. Exact
    // two-reservoir solution over dt with a constant local source.
    // These are optical proxies, not gas volume or a hull density map.
    // Mean rise through 12 cm at 0.24 m/s is a shallow plume estimate.
    // 1.6 s surface lifetime is a scenario within oceanic whitecap scales
    // (Callaghan et al. 2012, doi:10.1029/2012JC008147), not a reef fit.
    let rise = 0.24 / 0.12;
    let loss = 1. / 1.6;
    let vent = exp(-rise * dt);
    let fade = exp(-loss * dt);
    let transfer = rise * (fade - vent) / (rise - loss);
    let deposit = (1. - vent) / rise;
    let release = (1. - fade) / loss - transfer / rise;
    let surface_feed = if unsafe { USE_VENT } { (1. - fade) / loss } else { 0. };
    let retain = exp(-0.88 * dt);
    // Read the tracer footprint once for all four interpolations, and
    // use fixed rows for the contiguous output and pixel writes.
    let (prev, _) = prev.as_chunks::<4>();
    let (next_cells, _) = next.as_chunks_mut::<4>();
    let (pixel_cells, _) = a.pixels.as_chunks_mut::<4>();
    let (next_rows, _) = next_cells.as_chunks_mut::<W>();
    let (pixel_rows, _) = pixel_cells.as_chunks_mut::<W>();
    let (velocity_rows, _) = velocity_cells.as_chunks::<W>();
    let (plume_rows, _) = below.as_chunks_mut::<W>();
    let far = [[0.; 3]; W];
    for j in 0..H {
        let drift = if nx != 0 && j < ROWS {
            &streaks[j * W..(j + 1) * W]
        } else {
            &far
        };
        let mean = a.mean[j] as f64;
        let fade_y = a.fade[W + j];
        let next = &mut next_rows[j];
        let pixels = &mut pixel_rows[j];
        let plume = &mut plume_rows[j];
        let velocity = &velocity_rows[j];
        for (i, &[ix, iy, energy]) in drift.iter().enumerate() {
            // Keep velocity[] as the undisturbed particle field. Jets,
            // spray and the board sample those vortices independently.
            let [pu, pw, turbulent, head] = velocity[i];
            let u = pu as f64 + ix as f64;
            let w = pw as f64 + iy as f64;
            let edge = a.fade[i] * fade_y;
            let x = i as f64 + dx - S * u * dt;
            let y = j as f64 - S * (mean + w) * dt;
            let (mut bubbles, mut gas) = (0., 0.);
            let (mut du, mut dv) = (0., 0.);
            if !init && x >= 0. && x < (W - 1) as f64 && y >= 0. && y < (H - 1) as f64 {
                let (column, row) = (x as usize, y as usize);
                let p = column + row * W;
                let fx = x - column as f64;
                let fy = y - row as f64;
                let left = &prev[p];
                let right = &prev[p + 1];
                let lower_left = &prev[p + W];
                let lower_right = &prev[p + W + 1];
                let at = |c| {
                    let upper = mix(left[c] as f64, right[c] as f64, fx);
                    let lower = mix(lower_left[c] as f64, lower_right[c] as f64, fx);
                    mix(upper, lower, fy)
                };
                du = at(0);
                dv = at(1);
                bubbles = at(2);
                let gas_row = |i: usize| mix(old[i] as f64, old[i + 1] as f64, fx);
                gas = mix(gas_row(p), gas_row(p + W), fy);
            }
            // Bubbles surface from the turbulent layer, then persist as
            // white streaks following each recirculation. These rates are
            // tuned optical lifetimes, independent of hull aeration.
            let source = bubble_source(turbulent, if surface_feed > 0. { 0. } else { energy });
            let x_drift = (edge * (du * retain + dt * u)) as f32;
            let y_drift = (edge * (dv * retain + dt * w)) as f32;
            plume[i] = (edge * (gas * vent + source * deposit)) as f32;
            let surface = (edge * (bubbles * fade + gas * transfer + source * release
                + surface_feed * energy as f64)) as f32;
            let height_delta = elevation(edge, head);
            next[i] = [x_drift, y_drift, surface, height_delta];
            // Both signs of zero encode to the same neutral pixel.
            let empty_pixel = (x_drift.to_bits()
                | y_drift.to_bits()
                | surface.to_bits()
                | height_delta.to_bits())
                & 0x7fff_ffff == 0;
            pixels[i] = if empty_pixel {
                [128, 128, 0, 128]
            } else {
                [
                    encode(128. + 78. * pack_drift(x_drift)),
                    encode(128. + 78. * pack_drift(y_drift)),
                    encode(255. * surface as f64 / (1. + surface as f64)),
                    encode(128. + 550. * height_delta as f64),
                ]
            };
        }
    }
}

// Soft shoulder on UV distortion in fast jets. Hard clamping makes
// a frozen plateau in the trough.
#[inline(always)]
fn pack_drift(x: f32) -> f64 {
    let value = x as f64;
    let excess = value.abs() - 0.85;
    if excess <= 0. {
        value
    } else {
        value.signum() * (0.85 + excess / (1. + excess / 0.76))
    }
}

// Uint8ClampedArray rounds nearest, ties to even. The clamped value
// plus 2^52 has a spacing of 1. Extract that integer from its low byte.
#[inline(always)]
fn encode(x: f64) -> u8 {
    (x.clamp(0., 255.) + (1_u64 << 52) as f64).to_bits() as u8
}

// Two mesh time slices, plus solver input, flux source terms and output.
// The mesh never aliases the flux workspace during a physics prediction.
const N: usize = 112 * NZ;
static mut WATER: [f32; N * 21] = [0.; N * 21];
// Optional co-deposit of signed X momentum per clear water density,
// per surface area per second. Existing D supplies the Z component.
static mut WATER_DEPOSIT_X: [f32; N] = [0.; N];
#[no_mangle]
pub extern "C" fn water_deposit_x_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(WATER_DEPOSIT_X).cast()
}
#[no_mangle]
pub extern "C" fn water_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(WATER).cast()
}

// Entrained gas is stored as volume per unit surface area (m). Liquid
// transport and the existing turbulent-energy proxy keep their own state.
const GAS_LIMIT: f64 = 0.23 / 0.77;
const GAS_VENT_RATE: f64 = 0.90;
const GAS_DIFFUSIVITY: f64 = 0.12; // m²/s, illustrative mixing coefficient
#[repr(C)]
struct Bubbles {
    old: [f32; N],
    source: [f32; N],
    next: [f32; N],
    x_flux: [f64; N],
    z_flux: [f64; N],
    usable: [f64; N],
    retained: [f64; N],
}
static mut BUBBLES: Bubbles = Bubbles {
    old: [0.; N], source: [0.; N], next: [0.; N],
    x_flux: [0.; N], z_flux: [0.; N], usable: [0.; N], retained: [0.; N],
};
// Sum in cell-depth units. Multiply by cell area for cubic metres.
// Old, source, net boundary import, carrier loss, vent, overflow, next, shift loss.
static mut GAS_BUDGET: [f64; 8] = [0.; 8];
#[no_mangle]
pub extern "C" fn water_air_ptr() -> *mut u8 {
    core::ptr::addr_of_mut!(BUBBLES).cast()
}
#[no_mangle]
pub extern "C" fn water_air_budget() -> *mut f64 {
    core::ptr::addr_of_mut!(GAS_BUDGET).cast()
}

#[inline(always)]
fn exposed_liquid(liquid: f64, expansion: f64, bed_rise: f64) -> f64 {
    (liquid - bed_rise / expansion).max(0.)
}

#[inline]
fn air_state(
    gas: &mut Bubbles, old: &[f32], grid: &[f32], depth_at: impl Fn(usize) -> f64,
    nx: usize, dt: f64, dx: f64, dz: f64,
) {
    let air_at = |k: usize| {
        let h = (depth_at(k) + old[4 * k] as f64).max(0.);
        (h, if h > 0.00001 { gas.old[k] as f64 / h } else { 0. })
    };
    let transfer = |k: usize, n: usize, mass: f64, spacing: f64| {
        let ((hl, a), (hr, b)) = (air_at(k), air_at(n));
        let advected = mass * if mass >= 0. { a } else { b };
        if a == b {
            return advected;
        }
        let (l, r) = (depth_at(k), depth_at(n));
        let base = l.min(r);
        // The gas tracer diffuses through the same exposed liquid
        // aperture used by the pressure and mass flux. A bulk mixture
        // loses total height, rather than liquid height, at a sill.
        let wet = exposed_liquid(hl, 1. + a, l - base).min(exposed_liquid(hr, 1. + b, r - base));
        advected + GAS_DIFFUSIVITY / spacing * wet * (a - b)
    };
    let n = nx * NZ;
    let rx = dt / dx;
    let rz = dt / dz;
    for i in 0..nx - 1 {
        for j in 1..NZ - 1 {
            let k = i * NZ + j;
            gas.x_flux[k] = transfer(k, k + NZ, gas.x_flux[k], dx);
        }
    }
    for i in 1..nx - 1 {
        for j in 0..NZ - 1 {
            let k = i * NZ + j;
            gas.z_flux[k] = transfer(k, k + 1, gas.z_flux[k], dz);
        }
    }
    gas.usable[..n].fill(0.);
    for i in 1..nx - 1 {
        for j in 1..NZ - 1 {
            let k = i * NZ + j;
            let out = rx * (gas.x_flux[k].max(0.) - gas.x_flux[k - NZ].min(0.))
                + rz * (gas.z_flux[k].max(0.) - gas.z_flux[k - 1].min(0.));
            // Remove at most the available inventory even when subtraction
            // of the parent flow lets a near-dry face carry a large scalar.
            gas.usable[k] = (gas.old[k] as f64 / out.max(1e-20)).min(1.);
        }
    }
    for i in 0..nx - 1 {
        for j in 1..NZ - 1 {
            let k = i * NZ + j;
            gas.x_flux[k] *= gas.usable[if gas.x_flux[k] >= 0. { k } else { k + NZ }];
        }
    }
    for i in 1..nx - 1 {
        for j in 0..NZ - 1 {
            let k = i * NZ + j;
            gas.z_flux[k] *= gas.usable[if gas.z_flux[k] >= 0. { k } else { k + 1 }];
        }
    }
    let budget = unsafe { &mut *core::ptr::addr_of_mut!(GAS_BUDGET) };
    gas.next[..n].fill(0.);
    let decay = exp(-GAS_VENT_RATE * dt);
    for i in 1..nx - 1 {
        let south = i * NZ;
        budget[2] += rz * (gas.z_flux[south] - gas.z_flux[south + NZ - 2]);
        for j in 1..NZ - 1 {
            let k = i * NZ + j;
            if i == 1 { budget[2] += rx * gas.x_flux[k - NZ]; }
            if i == nx - 2 { budget[2] -= rx * gas.x_flux[k]; }
            let source = dt * gas.source[k] as f64;
            let transported = (gas.old[k] as f64 + source
                + rx * (gas.x_flux[k - NZ] - gas.x_flux[k])
                + rz * (gas.z_flux[k - 1] - gas.z_flux[k])).max(0.);
            let retained = transported * gas.retained[k];
            let vented = decay * retained;
            let h = (depth_at(k) + grid[4 * k] as f64).max(0.);
            let inventory = if h > 0.00001 { vented.min(GAS_LIMIT * h) } else { 0. };
            gas.next[k] = inventory as f32;
            budget[1] += source;
            budget[3] += transported - retained;
            budget[4] += retained - vented;
            budget[5] += vented - inventory;
        }
    }
}

// Local depth-averaged response to the falling jet. Water depth here is
// limited by both the mixing depth and available water above the bed.
// u and w are perturbations about the shore-relative flow.
// We evolve h, hu, hw and h*e by exchanging one flux per shared face.
// Only the exported samples use height anomalies and specific values.
#[derive(Clone, Copy, Default)]
struct Cell {
    rest: f64,
    h: f64,
    // Expanded depth per metre of dense liquid. Air adds volume
    // without supporting weight in this homogeneous approximation.
    expansion: f64,
    u: f64,
    w: f64,
    e: f64,
    c: f64,
}
// Shared mass, impulse and tracer flux, with one-sided bed pressure.
type Flux = [f64; 6];

impl Cell {
    #[inline(always)]
    fn read(old: &[f32], k: usize, depth: f64, g: f64, gas: f64) -> Self {
        // In a moving window the prescribed parent depth can recede past
        // the previous free surface. Expose the bed without negative water.
        // This is a remap of the input, never a repair of an updated flux.
        let h = (depth + old[k] as f64).max(0.);
        if h == 0. {
            return Self { rest: depth, ..Self::default() };
        }
        let expansion = 1. + gas / h;
        Self {
            expansion,
            rest: depth,
            h,
            u: old[k + 1] as f64,
            w: old[k + 2] as f64,
            e: old[k + 3] as f64,
            c: sqrt(g * (h + gas)),
        }
    }

    // Two-wave HLL flux, in the translating trough frame. A crest can
    // reverse the through-flow. Transport shear and the entrained-energy
    // tracer with the signed mass flux, not the background return speed.
    #[inline(always)]
    fn face<const Z: bool, const BULK: bool>(self, r: Self, g: f64, flow: f64, diffusion: f64) -> Flux {
        // Hydrostatic reconstruction (Audusse et al., 2004). At a
        // depth step, expose both states to the higher bed. The imposed
        // carrier is external, so transport only departures from its
        // rest volume in the moving frame. A sill may block either side.
        let base = self.rest.min(r.rest);
        let at_face = |mut c: Cell| {
            if c.rest > base {
                if BULK && c.h > 0. {
                    c.h = exposed_liquid(c.h, c.expansion, c.rest - base);
                } else {
                    c.h = (c.h - (c.rest - base)).max(0.);
                }
                c.c = sqrt(g * c.h * c.expansion);
                if c.h == 0. {
                    c.u = 0.;
                    c.w = 0.;
                    c.e = 0.;
                }
            }
            c
        };
        let (l, r) = (at_face(self), at_face(r));
        if l.h == 0. && r.h == 0. {
            return [0.; 6];
        }
        // Translating the free-surface deficit can otherwise export
        // more than a whole water column from a nearly exposed shelf.
        // At unit Courant number the missing upwind depth cannot draw
        // more than the available depth on the opposite side. Reduce
        // only this imposed current, identically for both neighbours.
        let flow = if Z && l.h + r.h < base {
            if flow > 0. {
                flow * l.h / (base - r.h)
            } else {
                flow * r.h / (base - l.h)
            }
        } else {
            flow
        };
        let (v, t, v2, t2) = if Z {
            (l.w, l.u, r.w, r.u)
        } else {
            (l.u, l.w, r.u, r.w)
        };
        let a = v - flow;
        let b = v2 - flow;
        let right = (a + l.c).max(b + r.c).max(0.);
        let left = (l.c - a).max(r.c - b).max(0.);
        let den = 1. / (right + left);
        let ql = den * right * l.h * (a + left);
        let qr = den * left * r.h * (b - right);
        let pl = 0.5 * g * l.h * l.h * l.expansion;
        let pr = 0.5 * g * r.h * r.h * r.expansion;
        let mut mass = ql + qr;
        let mut normal = if BULK {
            ql * v + qr * v2 + den * (right * pl + left * pr)
        } else {
            ql * v + qr * v2 + 0.5 * g * den * (right * l.h * l.h + left * r.h * r.h)
        };
        // Resolve contacts between columns with equal pressure and
        // different liquid inventories. Keep both HLL bounds at dry
        // and rarefying faces. Star velocities translate with the patch.
        if BULK && l.h > 0. && r.h > 0. && left > 0. && right > 0. {
            let slow = l.h * (-left - a);
            let fast = r.h * (right - b);
            let star = (pr - pl + slow * a - fast * b) / (slow - fast);
            if star > -left && star < right {
                let (shock, speed, p) = if star >= 0. {
                    (slow, -left, pl + slow * (star - a))
                } else {
                    (fast, right, pr + fast * (star - b))
                };
                if p >= 0. {
                    mass = star * shock / (speed - star);
                    normal = mass * (star + flow) + p;
                }
            }
        }
        let tangent = mass * if mass > 0. { t } else { t2 };
        // Weak turbulent diffusion keeps the scalar out of one-cell
        // filaments. No artificial diffusion is added to the water volume.
        let tracer =
            mass * if mass > 0. { l.e } else { r.e } + diffusion * l.h.min(r.h) * (l.e - r.e);
        // Record the carrier subtraction separately for the exchange below.
        // Tracer and perturbation momentum still ride the full current.
        // Remove each side's own hydrostatic head so a uniform free
        // surface remains level even across a step in the sea floor.
        let transport = mass + flow * base;
        let l_normal = normal - pl;
        let r_normal = normal - pr;
        if Z {
            [transport, tangent, l_normal, tracer, r_normal, flow * base]
        } else {
            [transport, l_normal, tangent, tracer, r_normal, 0.]
        }
    }
}

// Volume and carried momentum are rounded separately to f32. A jet
// tail with zero represented discharge cannot carry a momentum source.
// This does not suppress pressure gradients from adjacent wet columns.
#[inline(always)]
fn injected(source: &[f32], k: usize, depth: f64) -> f64 {
    if source[k] > 0. { depth * source[2 * N + k] as f64 } else { 0. }
}

#[allow(clippy::too_many_arguments)]
fn advance<const BULK: bool>(
    old: &[f32],
    source: &[f32],
    deposit_x: &[f32],
    layer: &[f32],
    grid: &mut [f32],
    nx: usize,
    dt: f64,
    dx: f64,
    dz: f64,
    depth: f64,
    g: f64,
    flow: f64,
    mut air: Option<&mut Bubbles>,
) {
    let (rx, rz) = (dt / dx, dt / dz);
    let (damp, drain, decay) = (exp(-dt * 0.76), exp(-dt * 0.48), exp(-dt * 0.98));
    // Tuned unresolved eddy diffusivity (m²/s). Material transport
    // dominates mixing on both axes at the game's grid scales.
    const K: f64 = 0.17;
    let p = |k: usize| source[N + k] as f64;
    let rest_at = |k: usize| if layer.is_empty() { depth } else { layer[k] as f64 };
    let (inventory, mut exchange) = match air.as_deref_mut() {
        Some(gas) => (&gas.old[..], Some((&mut gas.x_flux, &mut gas.z_flux, &mut gas.retained))),
        None => (&[][..], None),
    };
    let read = |k: usize| {
        let q = if BULK { inventory[k] as f64 } else { 0. };
        Cell::read(old, 4 * k, rest_at(k), g, q)
    };
    let mut west = [[0.; 6]; NZ];
    for j in 1..NZ - 1 {
        west[j] = read(j).face::<false, BULK>(read(j + NZ), g, 0., K / dx);
    }
    for i in 1..nx - 1 {
        let edge = smooth(i.min(nx - 1 - i) as f64 / 5.);
        // Visit cells in the direction of the imposed carrier debit.
        // A restricted outgoing flux is the next cell's incoming flux.
        let reverse = flow < 0.;
        let start = if reverse { NZ - 2 } else { 1 };
        let mut c = read(i * NZ + start);
        let mut prior = if reverse {
            c.face::<true, BULK>(read((i + 1) * NZ - 1), g, flow, K / dz)
        } else {
            read(i * NZ).face::<true, BULK>(c, g, flow, K / dz)
        };
        for column in 1..NZ - 1 {
            let j = if reverse { NZ - 1 - column } else { column };
            let k = i * NZ + j;
            let next = read(if reverse { k - 1 } else { k + 1 });
            let (mut south, mut north) = if reverse {
                (next.face::<true, BULK>(c, g, flow, K / dz), prior)
            } else {
                (prior, c.face::<true, BULK>(next, g, flow, K / dz))
            };
            let east = c.face::<false, BULK>(read(k + NZ), g, 0., K / dx);
            // Pressure acts on the actual moving depth. New jet volume
            // contributes momentum once and dilutes the existing flow.
            let added = source[k] as f64;
            let mut h = c.h + (rx * (west[j][0] - east[0]) + rz * (south[0] - north[0])) + dt * added;
            if h < 0. {
                // The translated reference flow can withdraw more water
                // than remains after the multidimensional Riemann step.
                // Limit only its outgoing debit, preserving the shared
                // physical mass flux and every pressure and impulse.
                let out = if reverse { &mut south } else { &mut north };
                let keep = (-h / rz).min(out[5].abs());
                let sign = if reverse { -keep } else { keep };
                out[5] -= sign;
                out[0] -= sign;
                h += rz * keep;
            }
            let mut hu = c.h * c.u + rx*(west[j][4]-east[1])+rz*(south[1]-north[1]) - 0.5 * rx * c.h * (p(k + NZ) - p(k - NZ));
            if !deposit_x.is_empty() && source[k] > 0. && deposit_x[k] != 0. {
                hu += dt * deposit_x[k] as f64;
            }
            let hw = c.h * c.w + rx*(west[j][2]-east[2])+rz*(south[4]-north[2]) - 0.5 * rz * c.h * (p(k + 1) - p(k - 1))
                + dt * injected(source, k, depth);
            let he = c.h * c.e + (rx * (west[j][3] - east[3]) + rz * (south[3] - north[3])) + dt * depth * source[3 * N + k] as f64;
            // Damped open margins and leakage back into the parent
            // swell are sinks. The central face updates conserve volume.
            let fade = 1. - 11. * dt * (1. - edge * smooth(j.min(NZ - 1 - j) as f64 / 6.));
            // Subtracting a nonuniform imposed through-flux acts as an
            // exchange with the parent wave. A local sink must remove its
            // share of momentum and tracer too. Incoming background water
            // carries no perturbation. Divide by the pre-withdrawal depth.
            let withdrawn = (rz * (north[5] - south[5])).max(0.);
            grid[4 * k] = (fade * drain * (h - c.rest)) as f32;
            let post = c.rest + grid[4 * k] as f64;
            // A refill brings no perturbation momentum or turbulence.
            // A withdrawal takes its share with it. Equivalently, retain
            // min(1, post/pre) of the inventory, then divide by post.
            let carried = (h + withdrawn).max(post);
            let inverse = if h > 0. { fade / carried } else { 0. };
            // Do not export a velocity with no representable water.
            // A later solver call must not use it as a wave speed.
            if post > 0. {
                grid[4 * k + 1] = (damp * inverse * hu) as f32;
                grid[4 * k + 2] = (damp * inverse * hw) as f32;
                grid[4 * k + 3] = (decay * inverse * he.max(0.)) as f32;
            } else {
                grid[4 * k + 1..4 * k + 4].fill(0.);
            }
            if let Some((xf, zf, retention)) = exchange.as_mut() {
                if i == 1 { xf[k - NZ] = west[j][0] - west[j][5]; }
                if j == 1 { zf[k - 1] = south[0] - south[5]; }
                xf[k] = east[0] - east[5];
                zf[k] = north[0] - north[5];
                let post = (c.rest + grid[4 * k] as f64).max(0.);
                retention[k] = if h > 0. { (post / (h + withdrawn)).min(1.) } else { 0. };
            }
            west[j] = east;
            prior = if reverse { south } else { north };
            c = next;
        }
    }
    if let Some(gas) = air { air_state(gas, old, grid, rest_at, nx, dt, dx, dz); }
}

#[no_mangle]
pub extern "C" fn water_step(
    nx: usize,
    shift: i32,
    dt: f64,
    dx: f64,
    dz: f64,
    depth: f64,
    g: f64,
    flow: f64,
    variable: bool,
) {
    step_water::<false>(nx, shift, dt, dx, dz, depth, g, flow, variable, None, &[]);
}

#[no_mangle]
pub extern "C" fn water_step_air(
    nx: usize, shift: i32, dt: f64, dx: f64, dz: f64, depth: f64, g: f64, flow: f64, variable: bool,
) {
    let gas = unsafe { &mut *core::ptr::addr_of_mut!(BUBBLES) };
    step_water::<true>(nx, shift, dt, dx, dz, depth, g, flow, variable, Some(gas), &[]);
}

#[no_mangle]
pub extern "C" fn water_step_air_deposit(
    nx: usize, shift: i32, dt: f64, dx: f64, dz: f64, depth: f64, g: f64, flow: f64, variable: bool,
) {
    let gas = unsafe { &mut *core::ptr::addr_of_mut!(BUBBLES) };
    let lateral = unsafe { &*core::ptr::addr_of!(WATER_DEPOSIT_X) };
    step_water::<true>(nx, shift, dt, dx, dz, depth, g, flow, variable, Some(gas), lateral);
}

#[allow(clippy::too_many_arguments)]
fn step_water<const BULK: bool>(
    nx: usize, shift: i32, dt: f64, dx: f64, dz: f64, depth: f64,
    g: f64, flow: f64, variable: bool, mut air: Option<&mut Bubbles>, deposit_x: &[f32],
) {
    let field = unsafe { &mut *core::ptr::addr_of_mut!(WATER) };
    let (field, layer) = field.split_at_mut(20 * N);
    let layer = if variable {&layer[..]} else {&[]};
    let (input, grid) = field.split_at_mut(16 * N);
    let (input, source) = input.split_at_mut(12 * N);
    let n = 4 * nx * NZ;
    let old = &mut input[8 * N..8 * N + n];
    let grid = &mut grid[..n];
    grid.fill(0.);
    if let Some(gas) = air.as_deref_mut() {
        let budget = unsafe { &mut *core::ptr::addr_of_mut!(GAS_BUDGET) };
        budget.fill(0.);
        let gas = &mut gas.old[..nx * NZ];
        budget[0] = gas.iter().map(|&x| x as f64).sum();
        let offset = shift.unsigned_abs() as usize * NZ;
        if offset >= gas.len() {
            gas.fill(0.);
        } else if shift > 0 {
            let end = gas.len();
            gas.copy_within(offset..end, 0);
            gas[end-offset..].fill(0.);
        } else if shift < 0 {
            let end = gas.len();
            gas.copy_within(..end-offset, offset);
            gas[..offset].fill(0.);
        }
        let end = gas.len();
        gas[..NZ].fill(0.);
        gas[end-NZ..].fill(0.);
        for row in gas.chunks_exact_mut(NZ) { row[0] = 0.; row[NZ-1] = 0.; }
        budget[7] = budget[0] - gas.iter().map(|&x| x as f64).sum::<f64>();
    }
    // Re-index the previous time slice once. Newly entered columns
    // contain resting water but still receive this tick's jet source.
    if shift != 0 {
        let offset = shift.unsigned_abs() as usize * 4 * NZ;
        if offset >= n {
            old.fill(0.);
        } else if shift > 0 {
            old.copy_within(offset..n, 0);
            old[n - offset..].fill(0.);
        } else {
            old.copy_within(0..n - offset, offset);
            old[..offset].fill(0.);
        }
        old[..4 * NZ].fill(0.);
        old[n - 4 * NZ..].fill(0.);
    }
    // In the undisturbed layer the 20 Hz update is already within the
    // CFL bound. Subcycle only the faster nonlinear bores. Each substep
    // receives its own share of the same jet volume and impulse.
    let mut cx: f64 = 0.;
    let mut cz: f64 = 0.;
    for (k,v) in old.chunks_exact(4).enumerate() {
        let rest=if variable {layer[k] as f64} else {depth};
        let h = (rest + v[0] as f64).max(0.);
        let (u, w) = if h > 0. { (v[1] as f64, v[2] as f64) } else { (0., 0.) };
        // A receding bed can displace gas before the first substep.
        // Record that excess at remap, before transport or diffusion.
        let mut incoming_gas = 0.;
        let mut volume = 0.;
        if let Some(gas) = air.as_deref_mut() {
            let prior = gas.old[k] as f64;
            volume = if h > 0.00001 { prior.min(GAS_LIMIT * h) } else { 0. };
            incoming_gas = dt * gas.source[k] as f64;
            if volume < prior {
                gas.old[k] = volume as f32;
                let budget = unsafe { &mut *core::ptr::addr_of_mut!(GAS_BUDGET) };
                budget[5] += prior - gas.old[k] as f64;
            }
        }
        let c = sqrt(g * (h + volume));
        cx = cx.max(c + u.abs());
        cz = cz.max(c + (w - flow).abs());
        let j = k % NZ;
        if k < NZ || k >= (nx - 1) * NZ || j == 0 || j + 1 == NZ {
            continue;
        }
        let filled = h + dt * source[k] as f64;
        if filled <= 0. {
            continue;
        }
        // Estimate the whole-tick source-only state before choosing
        // the HLL step. The pressure impulse uses the old wet depth,
        // while volume enters with its recorded shoreward momentum.
        let px = -(source[N + k + NZ] as f64 - source[N + k - NZ] as f64) / (2. * dx);
        let pz = -(source[N + k + 1] as f64 - source[N + k - 1] as f64) / (2. * dz);
        if source[k] == 0. && px == 0. && pz == 0. {
            continue;
        }
        let incoming = injected(source, k, depth);
        let mut loaded_x = h * u + dt * h * px;
        if !deposit_x.is_empty() && source[k] > 0. && deposit_x[k] != 0. {
            loaded_x += dt * deposit_x[k] as f64;
        }
        let loaded_u = loaded_x / filled;
        let loaded_w = (h * w + dt * (h * pz + incoming)) / filled;
        let loaded_c = sqrt(g * (filled + volume + incoming_gas));
        cx = cx.max(loaded_c + u.abs().max(loaded_u.abs()));
        cz = cz.max(loaded_c + (w - flow).abs().max((loaded_w - flow).abs()));
    }
    let steps = ceil(dt * (cx / dx + cz / dz) / 0.81).max(1.) as usize;
    for i in 0..steps {
        if i > 0 {
            old.copy_from_slice(grid);
            if let Some(gas) = air.as_deref_mut() { gas.old.copy_from_slice(&gas.next); }
        }
        advance::<BULK>(
            old,
            source,
            deposit_x,
            layer,
            grid,
            nx,
            dt / steps as f64,
            dx,
            dz,
            depth,
            g,
            flow,
            air.as_deref_mut(),
        );
    }
    if let Some(gas) = air {
        let budget = unsafe { &mut *core::ptr::addr_of_mut!(GAS_BUDGET) };
        budget[6] = gas.next[..nx * NZ].iter().map(|&x| x as f64).sum();
    }
}
