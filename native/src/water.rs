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

fn impact_drift(out: &mut Streaks, offset: f64, nx: usize, left_a: i32, left_b: i32, t: f64) {
    let wave = crate::shape::render_frame();
    let grid = unsafe { &*core::ptr::addr_of!(WATER) };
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
                    let l = grid[p] as f64;
                    let r = grid[p + 4 * NZ] as f64;
                    layer[j][n] += weight * (l + (u - ix) * (r - l));
                    active |= l.abs() > 1e-7 || r.abs() > 1e-7;
                }
            }
        }
        if !active {
            continue;
        }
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
                field(2) as f32,
            ];
        }
    }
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
    let streaks = unsafe { &mut *core::ptr::addr_of_mut!(STREAKS) };
    if nx != 0 {
        impact_drift(streaks, offset, nx, left_a, left_b, t);
    }
    let a = unsafe { &mut *core::ptr::addr_of_mut!(FOAM) };
    let v = &mut a.velocity;
    v.fill(0.);
    let h = 1. - f;
    for e in a.eddies[..8 * n].chunks_exact(8) {
        let lerp = |j: usize| h * e[j] as f64 + f * e[j + 4] as f64;
        let r2 = lerp(2);
        let g = lerp(3) * developed;
        let r = 3. * sqrt(r2);
        let ix = (lerp(0) - offset) * S;
        let iy = (lerp(1) + 10.) * S;
        let lo = ceil(ix - r * S) as usize;
        let hi = (floor(ix + r * S) as usize).min(W - 1);
        for j in ceil(iy - r * S) as usize..=(floor(iy + r * S) as usize).min(H - 1) {
            let y = (j as f64 - iy) / S;
            for i in lo..=hi {
                let x = (i as f64 - ix) / S;
                let d = x * x + y * y;
                if d > 9. * r2 {
                    continue;
                }
                let w = crate::eddies::spin(g, r2, d);
                let energy = w * w * r2;
                let k = 4 * (j * W + i);
                v[k] = (v[k] as f64 - w * y) as f32;
                v[k + 1] = (v[k + 1] as f64 + w * x) as f32;
                v[k + 2] = (v[k + 2] as f64 + energy) as f32;
                v[k + 3] = (v[k + 3] as f64 + energy * (1.65 * d / r2 - 1.)) as f32;
            }
        }
    }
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
    let retain = exp(-0.88 * dt);
    for j in 0..H {
        for i in 0..W {
            let k = 4 * (j * W + i);
            let [ix, iy, energy] = if nx != 0 && j < ROWS {
                streaks[j * W + i]
            } else {
                [0.; 3]
            };
            // Keep velocity[] as the undisturbed particle field. Jets,
            // spray and the board sample those vortices independently.
            let u = v[k] as f64 + ix as f64;
            let w = v[k + 1] as f64 + iy as f64;
            let edge = a.fade[i] * a.fade[W + j];
            let x = i as f64 + dx - S * u * dt;
            let y = j as f64 - S * (a.mean[j] as f64 + w) * dt;
            let (mut bubbles, mut gas) = (0., 0.);
            let (mut du, mut dv) = (0., 0.);
            if !init && x >= 0. && x < (W - 1) as f64 && y >= 0. && y < (H - 1) as f64 {
                let p = 4 * (x as usize + W * y as usize);
                let at = |k| bilinear(prev, p + k, STRIDE, x - x as usize as f64, y - y as usize as f64);
                du = at(0);
                dv = at(1);
                bubbles = at(2);
                let r = p / 4;
                let fx = x - x as usize as f64;
                let row = |i: usize| mix(old[i] as f64, old[i + 1] as f64, fx);
                gas = mix(row(r), row(r + W), y - y as usize as f64);
            }
            // Bubbles surface from the turbulent layer, then persist as
            // white streaks following each recirculation. These rates are
            // tuned optical lifetimes, independent of hull aeration.
            let source = 0.52 * (v[k + 2] as f64 - 0.085).max(0.) + 0.85 * energy as f64;
            let pressure = v[k + 3] as f64 / (2. * 9.81);
            next[k] = (edge * (du * retain + dt * u)) as f32;
            next[k + 1] = (edge * (dv * retain + dt * w)) as f32;
            below[k / 4] = (edge * (gas * vent + source * deposit)) as f32;
            next[k + 2] = (edge * (bubbles * fade + gas * transfer + source * release)) as f32;
            next[k + 3] = (edge * pressure / (1. + pressure.abs() * 4.5)) as f32;
            a.pixels[k] = encode(128. + 78. * pack_drift(next[k]));
            a.pixels[k + 1] = encode(128. + 78. * pack_drift(next[k + 1]));
            a.pixels[k + 2] = encode(255. * next[k + 2] as f64 / (1. + next[k + 2] as f64));
            a.pixels[k + 3] = encode(128. + 550. * next[k + 3] as f64);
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
static mut WATER: [f32; N * 20] = [0.; N * 20];
#[no_mangle]
pub extern "C" fn water_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(WATER).cast()
}

// Local depth-averaged response to the falling jet. Water depth here is
// the thickness of the active layer, not bathymetry or the height of the
// carrier swell. u and w are perturbations about the shore-relative flow.
// We evolve h, hu, hw and h*e by exchanging one flux per shared face.
// Only the exported samples use height anomalies and specific values.
#[derive(Clone, Copy, Default)]
struct Cell {
    h: f64,
    u: f64,
    w: f64,
    e: f64,
    c: f64,
}
type Flux = [f64; 4];

impl Cell {
    #[inline(always)]
    fn read(old: &[f32], k: usize, depth: f64, g: f64) -> Self {
        let h = depth + old[k] as f64;
        Self {
            h,
            u: old[k + 1] as f64,
            w: old[k + 2] as f64,
            e: old[k + 3] as f64,
            c: sqrt(g * h),
        }
    }

    // Two-wave HLL flux, in the translating trough frame. A crest can
    // reverse the through-flow. Transport shear and the entrained-energy
    // tracer with the signed mass flux, not the background return speed.
    #[inline(always)]
    fn face<const Z: bool>(self, r: Self, g: f64, flow: f64, diffusion: f64) -> Flux {
        let l = self;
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
        let mass = ql + qr;
        let normal = ql * v + qr * v2 + 0.5 * g * den * (right * l.h * l.h + left * r.h * r.h);
        let tangent = mass * if mass > 0. { t } else { t2 };
        // Weak turbulent diffusion keeps the scalar out of one-cell
        // filaments. No artificial diffusion is added to the water volume.
        let tracer =
            mass * if mass > 0. { l.e } else { r.e } + diffusion * l.h.min(r.h) * (l.e - r.e);
        if Z {
            [mass, tangent, normal, tracer]
        } else {
            [mass, normal, tangent, tracer]
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn advance(
    old: &[f32],
    source: &[f32],
    grid: &mut [f32],
    nx: usize,
    dt: f64,
    dx: f64,
    dz: f64,
    depth: f64,
    g: f64,
    flow: f64,
) {
    let (rx, rz) = (dt / dx, dt / dz);
    let (damp, drain, decay) = (exp(-dt * 0.76), exp(-dt * 0.48), exp(-dt * 0.98));
    // Tuned unresolved eddy diffusivity (m²/s). Material transport
    // dominates mixing on both axes at the game's grid scales.
    const K: f64 = 0.17;
    let p = |k: usize| source[N + k] as f64;
    let read = |k| Cell::read(old, 4 * k, depth, g);
    let mut west = [[0.; 4]; NZ];
    for j in 1..NZ - 1 {
        west[j] = read(j).face::<false>(read(j + NZ), g, 0., K / dx);
    }
    for i in 1..nx - 1 {
        let edge = smooth(i.min(nx - 1 - i) as f64 / 5.);
        let mut c = read(i * NZ + 1);
        let mut south = read(i * NZ).face::<true>(c, g, flow, K / dz);
        for j in 1..NZ - 1 {
            let k = i * NZ + j;
            let next = read(k + 1);
            let north = c.face::<true>(next, g, flow, K / dz);
            let east = c.face::<false>(read(k + NZ), g, 0., K / dx);
            let diff = |n: usize| rx * (west[j][n] - east[n]) + rz * (south[n] - north[n]);
            // Pressure acts on the actual moving depth. New jet volume
            // contributes momentum once and dilutes the existing flow.
            let h = c.h + diff(0) + dt * source[k] as f64;
            let hu = c.h * c.u + diff(1) - 0.5 * rx * c.h * (p(k + NZ) - p(k - NZ));
            let hw = c.h * c.w + diff(2) - 0.5 * rz * c.h * (p(k + 1) - p(k - 1))
                + dt * depth * source[2 * N + k] as f64;
            let he = c.h * c.e + diff(3) + dt * depth * source[3 * N + k] as f64;
            // Damped open margins and leakage back into the parent
            // swell are sinks. The central face updates conserve volume.
            let fade = 1. - 11. * dt * (1. - edge * smooth(j.min(NZ - 1 - j) as f64 / 6.));
            let inverse = fade / h;
            grid[4 * k] = (fade * drain * (h - depth)) as f32;
            grid[4 * k + 1] = (damp * inverse * hu) as f32;
            grid[4 * k + 2] = (damp * inverse * hw) as f32;
            grid[4 * k + 3] = (decay * inverse * he.max(0.)) as f32;
            west[j] = east;
            south = north;
            c = next;
        }
    }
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
) {
    let field = unsafe { &mut *core::ptr::addr_of_mut!(WATER) };
    let (input, grid) = field.split_at_mut(16 * N);
    let (input, source) = input.split_at_mut(12 * N);
    let n = 4 * nx * NZ;
    let old = &mut input[8 * N..8 * N + n];
    let grid = &mut grid[..n];
    grid.fill(0.);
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
    for v in old.chunks_exact(4) {
        let c = sqrt(g * (depth + v[0] as f64));
        cx = cx.max(c + (v[1] as f64).abs());
        cz = cz.max(c + (v[2] as f64 - flow).abs());
    }
    let steps = ceil(dt * (cx / dx + cz / dz) / 0.81).max(1.) as usize;
    for i in 0..steps {
        if i > 0 {
            old.copy_from_slice(grid);
        }
        advance(
            old,
            source,
            grid,
            nx,
            dt / steps as f64,
            dx,
            dz,
            depth,
            g,
            flow,
        );
    }
}
