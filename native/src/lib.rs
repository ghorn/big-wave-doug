#![no_std]

mod doll;
mod drink;
mod eddies;
mod fragments;
mod math;
mod open;
mod gate;
mod ripple;
mod canyon;
mod shape;
mod wake;

mod foil;
mod physics;
mod sea;
mod spray;
mod surge;
mod water;

#[panic_handler]
fn panic(_p: &core::panic::PanicInfo) -> ! {
    core::arch::wasm32::unreachable()
}

// Preserve the browser's double-precision math for trajectory comparisons.
// Use pure Math imports for operations absent in no_std. No callbacks
// into render or simulation state are allowed while scratch is borrowed.
mod host {
    #[link(wasm_import_module = "math")]
    extern "C" {
        pub fn sin(x: f64) -> f64;
        pub fn cos(x: f64) -> f64;
        pub fn exp(x: f64) -> f64;
        pub fn atan2(y: f64, x: f64) -> f64;
        pub fn pow(x: f64, y: f64) -> f64;
        pub fn hypot(x: f64, y: f64) -> f64;
        pub fn sqrt(x: f64) -> f64;
        pub fn floor(x: f64) -> f64;
        pub fn ceil(x: f64) -> f64;
    }
}
macro_rules! scalar {
    ($($name:ident),+) => {$(
        #[inline(always)] pub fn $name(x:f64)->f64 {unsafe{host::$name(x)}}
    )+}
}
scalar!(sin, cos, exp, sqrt, floor, ceil);
#[inline(always)]
pub fn atan2(y: f64, x: f64) -> f64 {
    unsafe { host::atan2(y, x) }
}
#[inline(always)]
pub fn pow(x: f64, y: f64) -> f64 {
    unsafe { host::pow(x, y) }
}

#[inline(always)]
pub fn hypot(x: f64, y: f64) -> f64 {
    unsafe { host::hypot(x, y) }
}
