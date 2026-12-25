// Passive wake. The simulation retains each rail release in its own
// frame, and these kernels reconstruct the current track once per draw.
use crate::math::smooth;
use crate::eddies::current;
use crate::shape::section;
use crate::spray::metric;
use crate::{ceil, cos, exp, floor, hypot, sin, sqrt};
const SIZE: usize = 352;
const TEXELS: usize = SIZE * SIZE;
const ACROSS: f64 = 8.;
const LIFE: f64 = 3.;
const RANGE: f64 = 21.;
const SCALE: f64 = SIZE as f64 / (2. * RANGE);
const ORIGIN: f64 = (SIZE - 1) as f64 / 2.;
const N: usize = 384;
static mut DATA: [[u8; 4]; TEXELS] = [[0; 4]; TEXELS];
static mut WEIGHT: [f32; TEXELS] = [0.; TEXELS];
// Same compact wave packets for the browser rasterizer. One instance
// per surviving release. See wake-atlas.js for the six vec4 attributes.
static mut PACKETS: [[f32; 24]; N] = [[0.; 24]; N];
#[no_mangle]
pub extern "C" fn wake_packets() -> *mut f32 {
    core::ptr::addr_of_mut!(PACKETS).cast()
}
static mut RELEASES: [[f64; 22]; N] = [[0.; 22]; N];
// First 19 columns feed spray_tails directly. The remaining values
// describe the footprint in the local water-relative track frame.
pub(super) static mut TRACK: [[f64; 23]; N] = [[0.; 23]; N];
#[no_mangle]
pub extern "C" fn wake_releases() -> *mut f64 {
    core::ptr::addr_of_mut!(RELEASES).cast()
}
#[no_mangle]
pub extern "C" fn wake_track() -> *mut f64 {
    core::ptr::addr_of_mut!(TRACK).cast()
}
#[no_mangle]
pub extern "C" fn wake_pixels() -> *mut u8 {
    core::ptr::addr_of_mut!(DATA).cast()
}
// Carry the chart of each sample through to the ballistic spray stage.
pub(super) unsafe fn rear(i: usize) -> bool {
    RELEASES[i][21] != 0.
}
fn project(source: [f64; 22], mut length: f64, mut beam: f64) -> [f64; 23] {
    let [age, x, a, turn, f, l, w, edge, force, contact, depth, stand, radius, line, skew, _, _, _, mast, fan, bank, _] =
        source;
    let c = cos(turn);
    let s = sin(turn);
    let speed = hypot(f, l);
    let inv = 1. / speed.max(0.001);
    let forward = f * inv;
    let cross = l * inv;
    if mast != 0. {
        length = 0.12;
        beam = 0.022
    }
    let tx = c * forward - s * cross;
    let ty = s * forward + c * cross;
    let span = hypot(0.45 * length * cross, beam * forward);
    let push = ((l - 0.29 * length * w) / (2_f64.max(0.56 * speed)) - 0.46 * edge - 0.019 * force)
        .clamp(-1., 1.);
    // A slipping board sweeps the rail sideways. A flying foil only leaves
    // the mast wake, independent of its board's length and beam.
    let swept = speed * 2. * span;
    let churn = swept * (1. + (0.6_f64.min(5. * depth)) + 0.24 * edge.abs() + 1.28 * fan);
    let strength = if mast != 0. {
        0.29 * mast * smooth(speed / 4.)
    } else if contact != 0. {
        // A submerged rail still breaks water with a prone rider.
        // Weight the old spray attenuation by wetted draft.
        let loaded = stand + (1. - stand) * smooth(depth / 0.095);
        smooth(speed / 2.2) * (0.26 + 0.74 * loaded) * (1. - exp(-0.26 * churn))
    } else {
        0.
    };
    [
        age,
        1.,
        strength,
        fan,
        bank,
        push,
        mast,
        cross * cross,
        forward,
        speed,
        c,
        s,
        line,
        x,
        a,
        skew,
        radius,
        0.,
        0.,
        tx,
        ty,
        cross,
        span,
    ]
}
// Midpoint current shear and exponentially fading eddy memory. Only
// move relative to the wave; translation is already in the surface.
fn transport(source: [f64; 22], dev: f64, travel: f64, p: &mut [f64; 23]) {
    let age = source[0];
    let a = source[2];
    let radius = source[12].max(0.4);
    let memory = (1. - exp(-age * 1.75)) / 1.75;
    let dx = source[15] * memory / source[13];
    let v0 = source[17];
    if source[21] != 0. {
        // rearA is affine in distance behind the crest (10 m/rad).
        // A particle keeps its tangent speed relative to the moving
        // water sheet. It never runs through the face or its free edge.
        p[13] = source[1] + dx - travel;
        p[14] = a + (v0 * age + source[16] * memory - dx * source[14]) / radius;
        p[17] = dx / age.max(0.00001);
        p[18] = v0;
        return;
    }
    let v1 = current((a + 0.5 * age * v0 / radius) * 7.);
    let v = v0 + dev * (v1 - current(a * 7.));
    let dy = age * v + source[16] * memory - dx * source[14];
    let x = source[1] + dx - travel;
    let r = section(x, false).0;
    let scale = metric(a + 0.5 * dy / radius, &r);
    let angle = a + dy / (0.5 * (radius + scale)).max(0.4);
    p[1] = 1. - smooth((angle - r.edge + 0.18) / 0.28);
    p[13] = x;
    p[14] = angle;
    p[16] = metric(angle, &r).max(0.4);
    p[17] = dx / age.max(0.00001);
    p[18] = dy / age.max(0.00001);
}
// R = submerged turbulence, G = entrained air, BA = signed slopes of
// short gravity-wave packets. Amplitude and bandwidth are visual fits.
unsafe fn stamp(p: [f64; 23], a: f64, length: f64, beam: f64, instances: Option<&mut usize>) {
    let [age, edge, power, _, _, push, mast, broad, forward, speed, _, _, line, px, pa, skew, radius, _, _, tx, ty, cross, span] =
        p;
    let border = px.abs().max(ACROSS * (pa - a).abs());
    let fade = 1. - smooth((border - RANGE + 5.) / 5.);
    let strength = power * edge * fade * (1. - smooth(age / LIFE)) * exp(-age * 0.34);
    if strength < 0.009 {
        return;
    }
    let lag = if mast != 0. {
        0.32 * forward
    } else {
        0.22 * length * forward.abs() - beam * broad * 0.8
    };
    let reaction = push * (1. - exp(-age * 1.55)) * 0.84;
    let along = -lag + 0.065 * speed * (1. - exp(-age * 2.)) + reaction * cross;
    let drift = reaction * forward + if mast != 0. { 0.32 * cross } else { 0. };
    let x = (tx * along - ty * drift) / line;
    let y = (ty * along + tx * drift - skew * x) / radius;
    let ox = ORIGIN + SCALE * (px + x);
    let oy = ORIGIN + SCALE * ACROSS * (pa + y - a);
    let fan = if mast != 0. {
        0.21 + 0.038 * speed
    } else {
        3.05_f64.min(0.72 + 0.12 * speed)
    };
    let width = span + age * (0.42 + 0.044 * speed);
    let front = span + fan * age;
    let rim = 0.126 + 0.24 * age + 0.065 * broad;
    // Gravity ripples and bubbles separate after release. The first
    // mode spanning the swept footprint sets a characteristic wavelength.
    // Keep >= 6 pixels per wave, especially for the unresolved mast wake.
    // Deep water is an approximation for short waves on the local chart.
    let lambda = (4. * span).max(6. / SCALE);
    let wave_k = core::f64::consts::TAU / lambda;
    let cp = sqrt(9.81 / wave_k);
    let group = span + 0.5 * cp * age;
    let width_rms = 0.40 * lambda + 0.1 * cp * age;
    let extent = (front + 3.4 * rim).max(group + 2. * width_rms);
    let reach = 0.24 + 0.013 * speed + 0.09 * age + 0.23 * broad;
    let rx = SCALE * (tx.abs() * reach + ty.abs() * extent) / line;
    let ry =
        SCALE * ACROSS * (ty.abs() * reach + tx.abs() * extent + skew.abs() * rx / SCALE) / radius;
    let left = (ceil(ox - rx) as usize).max(1);
    let right = (floor(ox + rx) as usize).min(SIZE - 2);
    let top = (ceil(oy - ry) as usize).max(1);
    let bottom = (floor(oy + ry) as usize).min(SIZE - 2);
    let ex = (tx * line + ty * skew) / SCALE;
    let ey = ty * radius / (ACROSS * SCALE);
    let nx = (tx * skew - ty * line) / SCALE;
    let ny = tx * radius / (ACROSS * SCALE);
    if let Some(n) = instances {
        if left <= right && top <= bottom {
            PACKETS[*n] = [
                left as f64, (right + 1) as f64, top as f64, (bottom + 1) as f64,
                ox, oy, ex, ey,
                nx, ny, reach, strength,
                0.52 * push * forward, broad, front, rim,
                width + 0.2, group, width_rms * width_rms, wave_k,
                span + cp * age, tx, ty, extent,
            ].map(|v| v as f32);
            *n += 1;
        }
        return;
    }
    // Clip each scanline before rasterizing a skinny diagonal track.
    let inverse = if ex.abs() > 1e-6 { 1. / ex } else { 0. };
    let half = inverse.abs() * reach;
    for row in top..=bottom {
        let dy = row as f64 - oy;
        let center = ox - inverse * ey * dy;
        let start = if inverse != 0. {
            left.max(ceil(center - half) as usize)
        } else {
            left
        };
        let stop = if inverse != 0. {
            right.min(floor(center + half) as usize)
        } else {
            right
        };
        let mut longitudinal = ex * (start as f64 - ox) + ey * dy;
        let mut lateral = nx * (start as f64 - ox) + ny * dy;
        for col in start..=stop {
            let (u, v, side) = (
                longitudinal,
                lateral.abs(),
                if lateral > 0. { 1. } else { -1. },
            );
            longitudinal += ex;
            lateral += nx;
            if u.abs() > reach || v > extent {
                continue;
            }
            let i = row * SIZE + col;
            let q = u / reach;
            let taper = strength * (1. - q * q);
            let bias = 1. + 0.52 * push * side * forward;
            let d = (v - front) / rim;
            let k = v / (width + 0.2);
            let bed = (1. - k * k).max(0.);
            let foam = (1. - 0.56 * d * d).max(0.);
            let distance = v - group;
            let envelope = (1. - 0.25 * distance * distance / (width_rms * width_rms)).max(0.);
            let score = taper * (bed + 0.85 * foam + 0.32 * envelope);
            if score <= WEIGHT[i] as f64 {
                continue;
            }
            WEIGHT[i] = score as f32;
            // The envelope travels at cg=cp/2, the oscillation at cp.
            let slope = if envelope > 0. {
                taper * envelope * envelope * bias * side * sin(wave_k * (v - span - cp * age))
            } else { 0. };
            DATA[i] = [
                (255. * (taper * bed * (0.80 + 0.5 * broad)).min(1.)) as u8,
                (255. * (taper * foam * bias * (1. - 0.18 * broad)).min(1.)) as u8,
                (128. - (82. * slope * ty).clamp(-126., 126.)) as u8,
                (128. + (82. * slope * tx).clamp(-126., 126.)) as u8,
            ];
        }
    }
}
// Mode 0 paints the whole wake. Modes 1 and 2 expose the very same
// projection and transport for single-release diagnostics. Mode 3 packs
// the same footprints for instanced drawing and returns the draw count.
#[no_mangle]
pub unsafe extern "C" fn wake_paint(
    mode: u32,
    count: usize,
    length: f64,
    beam: f64,
    a: f64,
    dev: f64,
    travel: f64,
) -> usize {
    let mut instances = 0;
    if mode == 0 {
        core::slice::from_raw_parts_mut(core::ptr::addr_of_mut!(DATA).cast::<[u8; 4]>(), TEXELS)
            .fill([0, 0, 128, 128]);
        core::ptr::write_bytes(core::ptr::addr_of_mut!(WEIGHT), 0, 1);
    }
    for i in 0..count {
        let release = RELEASES[i];
        let mut p = project(release, length, beam);
        if mode != 1 {
            transport(release, dev, travel, &mut p)
        }
        // The current chart alone owns the 2D foam atlas. Ballistic
        // droplets from both sides keep flying through the transition.
        if (mode == 0 || mode == 3) && rear(i) == rear(0) {
            stamp(p, a, length, beam, (mode == 3).then_some(&mut instances))
        }
        TRACK[i] = p;
    }
    instances
}
