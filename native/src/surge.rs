// Optical reconstruction of the high return fan. The pressure solver owns
// all parcels, including their retirement and contact with the receiving
// surface. This grid only estimates liquid fraction and light extinction.
use crate::shape::render_frame;
use crate::sqrt;
const NX: usize = 96;
const NY: usize = 28;
const NZ: usize = 36;
const SIZE: usize = NX * NY * NZ;
const CAP: usize = 4096;
static mut PACKETS: [[f32; 7]; CAP] = [[0.; 7]; CAP];
static mut MASS: [f32; SIZE] = [0.; SIZE];

static mut FIELD: [u8; 2 * SIZE] = [0; 2 * SIZE];
#[no_mangle]
pub extern "C" fn surge_ptr() -> *mut f32 {
    core::ptr::addr_of_mut!(PACKETS).cast()
}
#[no_mangle]
pub extern "C" fn surge_grid() -> *mut u8 {
    core::ptr::addr_of_mut!(FIELD).cast()
}

// Bounds of the full union of packet kernels before shadowing.
// The texture uses trilinear filtering, so keep one extra cell.
const EMPTY: [f32; 6] = [NX as f32, NY as f32, NZ as f32, 0., 0., 0.];
static mut SUPPORT: [f32; 6] = EMPTY;
#[no_mangle]
pub extern "C" fn surge_span() -> *const f32 {
    core::ptr::addr_of!(SUPPORT).cast()
}

#[inline]
fn idx(x: usize, y: usize, z: usize) -> usize {
    x + NX * (y + NY * z)
}
#[no_mangle]
pub unsafe extern "C" fn surge_add(count: usize, weight: f64, west: f64, clear: bool) {
    let s = render_frame();
    if clear {
        SUPPORT = EMPTY;
        core::ptr::write_bytes(core::ptr::addr_of_mut!(MASS), 0, 1);
    }
    if weight == 0. {
        return;
    }
    let mut prior = f32::INFINITY;
    let mut base = 0.;
    for k in 0..count.min(CAP) {
        let [u, h, d, amount, age, vy, w] = PACKETS[k];
        if u != prior {
            base = s.trough(u as f64 - s.travel);
            prior = u;
        }
        let age = age as f64;
        let speed = (vy as f64 + 9.81 * age).max(0.);
        // Anisotropic expansion of an unresolved cloud about its actual
        // trajectory. Truncated biweight, normalized per packet. The
        // horizontal width initially covers a single source cell.
        let rx = 1.4 + 0.049 * speed * age;
        let ry = 1.7 + 0.065 * speed * age;
        let rz = 1.5 + (0.061 * speed + 0.12 * (w.abs() as f64)) * age;
        let x = u as f64 - west - 0.5;
        let y = h as f64 + 2.5;
        let z = base + d as f64 + 1.5;
        let i0 = (x - rx + 1.) as usize;
        let i1 = ((x + rx + 1.) as usize).min(NX);
        let j0 = (y - ry + 1.) as usize;
        let j1 = ((y + ry + 1.) as usize).min(NY);
        let l0 = (z - rz + 1.) as usize;
        let l1 = ((z + rz + 1.) as usize).min(NZ);
        if i0 >= i1 || j0 >= j1 || l0 >= l1 {
            continue;
        }
        for (axis, (lo, hi)) in [(i0, i1), (j0, j1), (l0, l1)].into_iter().enumerate() {
            SUPPORT[axis] = SUPPORT[axis].min(lo as f32 - 1.);
            SUPPORT[3 + axis] = SUPPORT[3 + axis].max(hi as f32 + 1.);
        }
        // Integral of (1 - r²)² over a unit ball = 32π/105.
        let scale =
            amount as f64 * weight * (105. / (32. * core::f64::consts::PI)) / (rx * ry * rz);
        for l in l0..l1 {
            let a = (l as f64 - z) / rz;
            for j in j0..j1 {
                let b = (j as f64 - y) / ry;
                let r = 1. - a * a - b * b;
                if r <= 0. {
                    continue;
                }
                for i in i0..i1 {
                    let c = (i as f64 - x) / rx;
                    let f = (r - c * c).max(0.);
                    MASS[idx(i, j, l)] += (scale * f * f) as f32;
                }
            }
        }
    }
}
// March down the fixed sunlight direction. Resample the upstream
// optical path on each X plane. Surface lighting is approximate and
// does not feed back into thermal or momentum terms.
#[no_mangle]
pub unsafe extern "C" fn surge_light(sx: f64, sy: f64, sz: f64) -> f64 {
    let step = if sx < 0. { 1 } else { -1 };
    let inv = 1. / sx.abs().max(0.5);
    let dy = (sy * inv).clamp(0., 1.) as f32;
    // The beach light is above the horizon. At dawn it comes from
    // positive Z. Traverse away from the next Z/Y sample in memory
    // order so one plane of optical depth suffices for the march.
    let dz = (sz.abs() * inv).min(1.) as f32;
    let mut light = [0_f32; NY * NZ];
    let mut total = 0.;
    for x0 in 0..NX {
        let i = if step == 1 { x0 } else { NX - 1 - x0 };
        for z in 0..NZ {
            let k = if sz > 0. { z } else { NZ - 1 - z };
            let mut j = 0;
            while j < NY {
                let p = idx(i, j, k);
                let l = k * NY + j;
                let optical = if x0 == 0 || j + 1 == NY || z + 1 == NZ {
                    0.
                } else {
                    let b = if sz > 0. { l + NY } else { l - NY };
                    let top = light[l] + dy * (light[l + 1] - light[l]);
                    let low = light[b] + dy * (light[b + 1] - light[b]);
                    top + (low - top) * dz
                };
                let m = MASS[p];
                total += m as f64;
                let tau = m * inv as f32 * 180.;
                light[l] = optical + tau;
                FIELD[2 * p] = (sqrt(m as f64 * 32.) * 255.) as u8;
                FIELD[2 * p + 1] = (255. / (1. + optical + 0.5 * tau)) as u8;
                j += 1;
            }
        }
    }
    total
}
