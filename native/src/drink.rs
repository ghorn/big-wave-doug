// Pitch and roll control for the glass in the world frame. A damped
// rotational spring tracks the normal to the apparent free surface.
// The hand also deflects under transient load, relative to its supported
// resting position. Gains and joint limits are animation choices.
use crate::physics::{v, V};
static mut POSE: [f64; 12] = [0.; 12];
#[no_mangle]
pub extern "C" fn drink_ptr() -> *mut f64 {
    core::ptr::addr_of_mut!(POSE).cast()
}
fn read(a: &[f64], i: usize) -> V {
    v(a[i], a[i + 1], a[i + 2])
}
fn limit(x: V, max: f64) -> V {
    x.scale((max / x.len()).min(1.))
}
fn tangent(x: V, axis: V) -> V {
    x.plus(axis, -x.dot(axis))
}

#[no_mangle]
pub extern "C" fn drink_step(dt: f64, ax: f64, ay: f64, az: f64) {
    let a = unsafe { &mut *core::ptr::addr_of_mut!(POSE) };
    let gravity = v(0., -9.81, 0.);
    let acc = v(ax, ay, az);
    let load = acc.plus(gravity, -1.);
    let axis = read(a, 0);
    // Near free fall there is no unique up. Let damping hold the pose.
    let normal = load.scale(1. / load.len().max(1.5));
    let torque = tangent(normal, axis).scale(122.).plus(read(a, 3), -14.);
    let omega = limit(read(a, 3).plus(limit(torque, 68.), dt), 4.3);
    let up = axis.plus(omega, dt);
    let next = up.scale(1. / up.len());
    let offset = read(a, 6);
    let dv = limit(acc, 12.)
        .scale(-0.65)
        .plus(offset, -142.)
        .plus(read(a, 9), -16.);
    let velocity = read(a, 9).plus(dv, dt);
    let pos = limit(offset.plus(velocity, dt), 0.084);
    for (p, q) in a
        .chunks_exact_mut(3)
        .zip([next, tangent(omega, next), pos, velocity])
    {
        p.copy_from_slice(&[q.x, q.y, q.z]);
    }
}
