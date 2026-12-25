// Parcels shed from the advancing lip. Stateless reconstruction of the
// previous 480 ms lets replays, dropped frames and camera cuts agree.
// Each cell emits a packet with a shared launch velocity; the fragments
// separate under gravity and size-dependent exchange with moving air.
// A parcel is a visual sample of already-accounted-for jet volume.
use crate::math::smooth;
use crate::sea::water_at;
use crate::shape::render_frame;
use crate::{exp, floor, sin, sqrt};
use core::f64::consts::PI;
const PACKETS: usize = 620;
const DROPS: usize = 12;
const N: usize = PACKETS * DROPS;
const HISTORY: usize = 13;
struct Batch {
    position: [[f32; 3]; N],
    velocity: [[f32; 3]; N],
    appearance: [[f32; 4]; N],
    packets: [[f32; 14]; PACKETS],
    swell: [[f64; 3]; HISTORY],
}
static mut SPRAY: Batch = Batch {
    position: [[0.; 3]; N],
    velocity: [[0.; 3]; N],
    appearance: [[0.; 4]; N],
    packets: [[0.; 14]; PACKETS],
    swell: [[0.; 3]; HISTORY],
};
macro_rules! ptr {
    ($name:ident,$field:ident) => {
        #[no_mangle]
        pub extern "C" fn $name() -> usize {
            unsafe { core::ptr::addr_of_mut!(SPRAY.$field) as usize }
        }
    };
}
ptr!(fragments_xyz, position);
ptr!(fragments_velocity, velocity);
ptr!(fragments_tint, appearance);
ptr!(fragments_source, swell);
ptr!(fragments_packets, packets);
#[no_mangle]
pub extern "C" fn fragments_per_launch() -> usize {
    DROPS
}
#[no_mangle]
pub extern "C" fn fragments_capacity() -> usize {
    N
}

struct Stream(u32);
impl Stream {
    fn random(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(1664525).wrapping_add(1013904223);
        self.0 as f64 / 4294967296.
    }
}

#[no_mangle]
pub unsafe extern "C" fn fragments_step(wx: f64, wz: f64) -> usize {
    emit::<false>(wx, wz)
}
#[no_mangle]
pub unsafe extern "C" fn fragments_launch() -> usize {
    emit::<true>(0., 0.)
}

// Same launch reconstruction for reference and vertex shader. Only the
// flight of passive visual fragments is eligible for GPU evaluation.
unsafe fn emit<const PACKET: bool>(wx: f64, wz: f64) -> usize {
    let s = render_frame();
    let batch = &mut *core::ptr::addr_of_mut!(SPRAY);
    let mut n = 0;
    let first = floor((s.travel - s.pocket - 37.) * 10.) as i32;
    for idx in first..first + PACKETS as i32 {
        // Fixed beach coordinates keep emitters from following the camera.
        let mut rng = Stream((idx as u32).wrapping_mul(0x9e3779b9));
        let x = (idx as f64 + rng.random()) * 0.1 - s.travel;
        let phase = s.t / 0.48 + rng.random();
        let cycle = floor(phase);
        let age = (phase - cycle) * 0.48;
        rng.0 ^= (cycle as i32 as u32).wrapping_mul(0x5bd1e995);
        let mut past = s;
        past.t -= age;
        let z = age * 25.;
        let i = (z as usize).min(HISTORY - 2);
        let value = |k: usize| {
            batch.swell[i][k] + (z - i as f64) * (batch.swell[i + 1][k] - batch.swell[i][k])
        };
        past.pocket = value(0);
        past.height = value(1);
        past.dev = value(2);
        let r = past.section(x, false).0;
        let tip = r.edge - PI;
        if tip < 0.08 || r.spill {
            continue;
        }
        let near_tip = rng.random();
        // Most spray tears off the unsupported rim. Include occasional
        // bursting air pockets from the upper side of the sheet.
        let c = tip.min(1.78) * (1. - 0.74 * near_tip * near_tip * near_tip * rng.random());
        let (y, z) = r.bare(PI + c, past.t, past.dev);
        let p = r.parcel(c);
        let (vy, tangent) = (p.vy, p.speed);
        // Match the root-corrected vertical velocity used by the curtain.
        let vy0 = vy + r.root_shear(c, p.stretch) * p.stretch
            + 1.55 * (rng.random() - 0.4);
        let vz0 = tangent + 1.65 * (rng.random() - 0.23);
        let vx0 = 1.81 * (rng.random() - 0.5);
        let mass = (0.65 + 0.35 * rng.random())
            * smooth(tip / 0.45)
            * smooth((31. - (x + s.pocket + 6.).abs()) / 6.);
        let size = (r.h / 5.).clamp(0.55, 2.);
        let spread = 0.6 + 0.3 * sin(1.5 * r.u + past.t * 1.53);
        // Use the local normal for a release from the *outer* wet skin.
        let normal = 1. / sqrt(vy * vy + p.stretch * p.stretch);
        let (offset, _) = r.emission(p, c);
        let across = -offset * vy * normal;
        let shed = (tip - c).max(0.);
        let leading = 1. - smooth(shed / 0.22);
        // Expand the spray cone where free fall has stretched the
        // emitted water thin. The visual droplet sample has no mass
        // in the fluid ledger. Angular dispersion and opacity are fits.
        let fray = leading * p.thinning();
        let (oy, oz) = (
            y + offset * p.stretch * normal + r.root_offset(c, p, across),
            z + across,
        );
        if PACKET {
            // Two 16-bit halves survive a numeric Float32 upload exactly.
            // Keep the RNG at the start of the first drop, even on a seek.
            batch.packets[n] = [
                x as f32, oy as f32, oz as f32, age as f32,
                vx0 as f32, vy0 as f32, vz0 as f32, mass as f32,
                size as f32, (spread * (1. + 1.45 * fray)) as f32, fray as f32,
                if leading > 0.5 { 1. } else { 0. },
                (rng.0 >> 16) as f32, (rng.0 & 0xffff) as f32,
            ];
            n += 1;
            continue;
        }
        for j in 0..DROPS {
            let f = (j as f64 + rng.random()) / DROPS as f64;
            let a = age - 0.115 * f;
            let tiny = rng.random();
            let size_rand = rng.random();
            let seed = rng.random();
            let side = rng.random() - 0.5;
            let height = rng.random() - 0.5;
            let out = rng.random() - 0.32;
            if a <= 0. {
                continue;
            }
            let mist = j % 3 == 0 || (j == 7 && leading > 0.5);
            let diam = if mist {
                (0.19 + 0.57 * tiny) * sqrt(size)
            } else {
                0.021 + 0.112 * size_rand * size_rand
            };
            let gain = spread * (0.44 + 2.33 * tiny) * (1. + 1.45 * fray);
            // Analytic solution of dv/dt = (wind - v) / tau + gravity.
            let tau = if mist {
                0.22 + 0.56 * size_rand
            } else {
                0.46 + 0.95 * tiny
            };
            let decay = exp(-a / tau);
            let path = tau * (1. - decay);
            let ux = vx0 + side * gain - wx;
            let uy = vy0 + height * gain + 9.81 * tau;
            let uz = vz0 + out * gain - wz;
            let x = x + wx * a + ux * path + side * diam * 0.41;
            let y = oy - 9.81 * tau * a + uy * path;
            let z = oz + wz * a + uz * path;
            let gap = y - water_at(x, z);
            if gap <= 0. {
                continue;
            }
            // The thin, wind-torn fraction disperses rapidly. Only
            // spray close to impact should read as opaque whitewater.
            let dilution = if mist {
                (0.13 + 0.52 * fray + 0.71 * (1. - smooth(gap / 1.7))) * exp(-3.1 * a)
            } else {
                0.77
            };
            let alpha = mass
                * dilution
                * smooth(a / 0.043)
                * smooth((0.48 - age) / 0.115)
                * smooth(gap / (0.12 + diam * 0.4));
            if alpha < 0.008 {
                continue;
            }
            batch.position[n] = [x as f32, y as f32, z as f32];
            batch.velocity[n] = [
                (wx + decay * ux) as f32,
                (-9.81 * tau + decay * uy) as f32,
                (wz + decay * uz) as f32,
            ];
            batch.appearance[n] = [
                diam as f32,
                alpha as f32,
                seed as f32,
                if mist { 1. } else { 0. },
            ];
            n += 1;
        }
    }
    n
}
