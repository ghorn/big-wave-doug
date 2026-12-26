const url = new URL('./ocean.wasm?v=0f660fdfb38e', import.meta.url);
async function load() {
    const {sin, cos, floor, sqrt, ceil, exp, pow, hypot, atan2} = Math;
    const imports = { math: {sin, cos, floor, sqrt, ceil, exp, pow, hypot, atan2} };
    let module;
    if (url.protocol === 'file:') {
        const fs = await import(String('node:fs/promises'));
        module = await WebAssembly.instantiate(await fs.readFile(url), imports);
    }
    else {
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok)
            throw new Error('Could not load ocean.wasm, HTTP ' + response.status);
        module = response.headers.get('Content-Type')?.startsWith('application/wasm')
            ? await WebAssembly.instantiateStreaming(response, imports)
            : await WebAssembly.instantiate(await response.arrayBuffer(), imports);
    }
    // WebAssembly exposes untyped exports. native/types.mjs checks the
    // Rust declarations against the compiled module, including arity.
    return /** @type {import('./native/ocean.js').Ocean} */ (module.instance.exports);
}
const params = new URLSearchParams(globalThis.location?.search);
const profile = params.has('timings');
const samples = new Map();
const capacity = 600;
let frame = 0;
export function begin() { return profile ? performance.now() : 0; }
export function end(name, start) {
    if (!profile)
        return;
    const dt = performance.now() - start;
    let stat = samples.get(name);
    if (!stat) {
        stat = { ms: 0, calls: 0, frames: new Float64Array(capacity) };
        samples.set(name, stat);
    }
    stat.ms += dt;
    stat.calls++;
    stat.frames[frame % capacity] += dt;
}
export function nextFrame() {
    if (!profile)
        return;
    if (panel && frame % 30 === 0)
        updatePanel();
    ++frame;
    for (const stat of samples.values())
        stat.frames[frame % capacity] = 0;
}
function report() {
    const n = Math.min(frame, capacity - 1);
    const rows = {};
    const ms = (x) => Number(x.toFixed(4));
    for (const [name, stat] of samples) {
        const sorted = Array.from({ length: n }, (_, i) => stat.frames[(frame - i - 1) % capacity]).sort((a, b) => a - b);
        const pct = (q) => ms(sorted[Math.floor((n - 1) * q)] || 0);
        rows[name] = { calls: stat.calls, total: ms(stat.ms), perCall: ms(stat.ms / stat.calls),
            frames: n, mean: ms(sorted.reduce((a, b) => a + b, 0) / Math.max(1, n)), p50: pct(.5), p95: pct(.95), max: pct(1) };
    }
    return rows;
}
let panel;
function updatePanel() {
    if (!panel)
        return;
    const lines = ['CPU ms              mean   p95'];
    for (const [name, s] of samples) {
        if (name.startsWith('startup.'))
            continue;
        const n = Math.min(frame + 1, 120);
        const times = Array.from({ length: n }, (_, i) => s.frames[(frame - i) % capacity]).sort((a, b) => a - b);
        const avg = times.reduce((a, b) => a + b, 0) / n;
        if (avg < .005)
            continue;
        lines.push(name.padEnd(19) + avg.toFixed(2).padStart(5) + times[Math.floor(.95 * (n - 1))].toFixed(2).padStart(6));
    }
    panel.textContent = lines.join('\n') + '\n\nT  Hide   ·   Nested timings';
}
function togglePanel() {
    if (panel) {
        panel.remove();
        panel = undefined;
        return;
    }
    panel = document.createElement('pre');
    panel.style.cssText = 'position:fixed;right:12px;top:14%;z-index:30;color:#b8f9ef;background:#041e2ee8;border-radius:12px;padding:13px;font:12px/1.38 monospace;pointer-events:none;max-height:67vh;overflow:hidden';
    document.body.append(panel);
    updatePanel();
}
if (profile) {
    Object.assign(globalThis, { dougTimings: { report, print() { console.table(report()); }, reset() { samples.clear(); frame = 0; } } });
    if (typeof document !== 'undefined') {
        if (params.get('timings') === 'show')
            togglePanel();
        window.addEventListener('keydown', e => {
            if (e.code === 'KeyT' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey)
                togglePanel();
        });
    }
}
const start = begin();
export const wasm = await load().catch(error => {
    const status = globalThis.document?.getElementById('loading');
    if (status)
        status.textContent = 'Could not load the simulation. Reload the local game with WebAssembly enabled.';
    throw error;
});
end('startup.wasm', start);
