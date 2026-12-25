// The Wedge has a second crest peeling in the opposite direction. The
// reflected seam can be several seconds old when a local fold first
// tips. Opening the gate must not immediately put that old water at
// the foot of a brand new overhang.
//
// Use the earliest possible release time consistent with local pitch
// history, expressed below as an upper bound on the oldest connected
// ballistic parcel. Only the extra throw from the reflection is limited.
// The ordinary peeling front owns its own clock. This does not model
// detached spray or delay the collapse of a root that has gone away.
use super::{reflected_seam, Wave, RETURN_SPEED};
use crate::sea::jet_time;
use core::f64::consts::PI;

// Sample at the impact solver cadence, at fixed beach stations. The
// moving storage window includes the entire active overlap (9.4 m
// ahead to 17.5 m behind) plus at least 2.2 s of along-crest travel on
// either side. Its origin moves, its stations do not. The Wedge's
// incident envelope is spent at 28 s.
const HZ: usize = 20;
const DX: f64 = 0.125;
const DT: f64 = 1. / HZ as f64;
const NX: usize = (48. / DX) as usize + 1;
const NT: usize = HZ * 28 + 1;
const DELTA: f32 = (DX / RETURN_SPEED) as f32;

fn first(k: usize) -> i32 {
    ((reflected_seam(0., k as f64 * DT) - 20.) / DX) as i32
}

struct Peel {
    done: usize,
    data: [[f32; NX]; NT],
}

impl Peel {
    fn extend(&mut self, wave: Wave) {
        let k = self.done;
        let s = wave.sibling(k as f64 * DT, 0.);
        let start = first(k);
        let (past, rows) = self.data.split_at_mut(k);
        let now = &mut rows[0];
        let offset = first(k.saturating_sub(1)) - start;
        for (i, age) in now.iter_mut().enumerate() {
            // A stationary overhang cannot accumulate more than dt
            // seconds of flight during one interval. Use a single
            // physical release history for mesh, contact and spray.
            let prior = past.last().and_then(|p| p.get((i as i32 - offset) as usize));
            let bound = prior.copied().unwrap_or(0.) as f64 + DT;
            let u = (i as i32 + start) as f64 * DX;
            let (r, ..) = s.section_at::<false>(u, false, false);
            let supply = (r.edge - PI) * jet_time(r.h.max(0.1));
            *age = supply.min(bound) as f32;
        }

        // Bound the delay between adjacent parcels of this same crest
        // by the travel time of the prescribed return. This is a model
        // for along-crest coherence, not a measurement of peel speed.
        // The two sweeps give min_j(age[j] + |u_i - u_j| / speed).
        for i in 1..NX {
            now[i] = now[i].min(now[i - 1] + DELTA);
        }
        for i in (0..NX - 1).rev() {
            now[i] = now[i].min(now[i + 1] + DELTA);
        }
        self.done += 1;
    }

    fn sample(&self, k: usize, u: f64) -> f64 {
        let x = u / DX - first(k) as f64;
        let i = x as usize;
        debug_assert!(x >= 0. && i < NX - 1);
        let a = self.data[k][i] as f64;
        a + (self.data[k][i + 1] as f64 - a) * (x - i as f64)
    }
}

// Like BANK, this cache belongs to a single-threaded Wasm instance.
// Load a new approach and the history must be rebuilt from that bed.
// Replay, predictive lookahead and rendering may query in any order.
static mut PEEL: Peel = Peel { done: 0, data: [[0.; NX]; NT] };

pub(super) fn reset() {
    unsafe { PEEL.done = 0 }
}

pub(super) fn age(wave: Wave, u: f64, t: f64) -> f64 {
    let y = t * HZ as f64;
    let k = y as usize;
    if t <= 0. || k >= NT - 1 {
        return 0.;
    }
    // No nested cache mutation. extend only calls section_at::<false>.
    let peel = unsafe { &mut *core::ptr::addr_of_mut!(PEEL) };
    if peel.done <= k + 1 {
        let root = Wave { t: 1., travel: 0., ..wave };
        while peel.done <= k + 1 {
            peel.extend(root);
        }
    }
    let a = peel.sample(k, u);
    a + (peel.sample(k + 1, u) - a) * (y - k as f64)
}
