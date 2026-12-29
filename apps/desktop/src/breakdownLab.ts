// Review only (not for main): ?bd=a|b|c picks a layout, ?bdw= a width in rem, ?bdview=week a period.
const params = new URLSearchParams(window.location.search);
const layout = params.get("bd");
if (layout) document.documentElement.dataset.bd = layout;
const width = params.get("bdw");
if (width) window.localStorage.setItem("drifty.dashboard.breakdownWidth", width);
const view = params.get("bdview");
if (view) window.localStorage.setItem("drifty.dashboard.period.v1", view === "week" ? "Week" : "Today");
export {};
