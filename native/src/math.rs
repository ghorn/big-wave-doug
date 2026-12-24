//! Shared scalar and three-vector operations for the simulation and renderer.
use crate::sqrt;

#[inline]
pub(crate) fn sq(x: f64) -> f64 {
    x * x
}

#[inline]
pub(crate) fn sat(x: f64) -> f64 {
    x.clamp(0., 1.)
}

#[inline]
pub(crate) fn smooth(x: f64) -> f64 {
    let x = sat(x);
    x * x * (3. - 2. * x)
}

#[inline]
pub(crate) fn mix(a: f64, b: f64, f: f64) -> f64 {
    a + (b - a) * f
}

#[derive(Copy, Clone, Default)]
#[repr(C)]
pub(crate) struct V {
    pub(crate) x: f64,
    pub(crate) y: f64,
    pub(crate) z: f64,
}
pub(crate) fn v(x: f64, y: f64, z: f64) -> V {
    V { x, y, z }
}
impl V {
    #[inline]
    pub(crate) fn scale(self, k: f64) -> Self {
        v(self.x * k, self.y * k, self.z * k)
    }
    #[inline]
    pub(crate) fn add(self, b: Self) -> Self {
        v(self.x + b.x, self.y + b.y, self.z + b.z)
    }
    #[inline]
    pub(crate) fn plus(self, b: Self, k: f64) -> Self {
        self.add(b.scale(k))
    }
    #[inline]
    pub(crate) fn dot(self, b: Self) -> f64 {
        self.x * b.x + self.y * b.y + self.z * b.z
    }
    #[inline]
    pub(crate) fn len(self) -> f64 {
        sqrt(self.dot(self))
    }
    #[inline]
    pub(crate) fn store(self, out: &mut [f64], i: usize) {
        out[i] = self.x;
        out[i + 1] = self.y;
        out[i + 2] = self.z;
    }
    #[inline]
    pub(crate) fn load(out: &[f64], i: usize) -> Self {
        v(out[i], out[i + 1], out[i + 2])
    }
    #[inline]
    pub(crate) fn sub(self, b: Self) -> Self {
        v(self.x - b.x, self.y - b.y, self.z - b.z)
    }
    #[inline]
    pub(crate) fn cross(self, b: Self) -> Self {
        v(
            self.y * b.z - self.z * b.y,
            self.z * b.x - self.x * b.z,
            self.x * b.y - self.y * b.x,
        )
    }
    #[inline]
    pub(crate) fn unit(self) -> Self {
        let d = self.len();
        if d == 0. {
            self
        } else {
            self.scale(1. / d)
        }
    }
}
