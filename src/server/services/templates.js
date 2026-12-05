// Reusable video templates. Each defines typography, colours, transitions, intro/outro, caption style, scene layout and background.
export const TEMPLATES = [
  { id: "modern-saas", name: "Modern SaaS Showcase", description: "Clean dark UI framing with a confident sans-serif and violet accent.",
    colors: { bg: "#0b0d12", fg: "#f4f5f8", accent: "#6366f1", muted: "#9aa3b2" }, font: "DejaVu Sans", transition: "fade", layout: "contain",
    intro: { style: "title-left", seconds: 3 }, outro: { style: "title-left", seconds: 4, text: "Try it today" }, caption: { font: "DejaVu Sans", size: 0.043, position: "bottom", box: true, color: "#ffffff", highlight: "#a5b4fc" }, background: "solid dark with accent bar" },
  { id: "hackathon", name: "Hackathon Demo", description: "High-energy, bold type, amber accent — built for 2–3 minute pitches.",
    colors: { bg: "#0f0a1e", fg: "#ffffff", accent: "#f59e0b", muted: "#c4b5fd" }, font: "DejaVu Sans", transition: "cut", layout: "contain",
    intro: { style: "title-center", seconds: 2.5 }, outro: { style: "title-center", seconds: 3, text: "Thanks for watching" }, caption: { font: "DejaVu Sans", size: 0.05, position: "bottom", box: false, color: "#ffffff", highlight: "#fbbf24" }, background: "deep violet with amber accent" },
  { id: "minimal-portfolio", name: "Minimal Portfolio", description: "Light, quiet, serif titles for personal project showcases.",
    colors: { bg: "#f6f5f1", fg: "#16161a", accent: "#16161a", muted: "#6b6b73" }, font: "DejaVu Serif", transition: "fade", layout: "contain",
    intro: { style: "title-left", seconds: 3 }, outro: { style: "title-left", seconds: 3, text: "Thank you" }, caption: { font: "DejaVu Serif", size: 0.04, position: "bottom", box: false, color: "#16161a", highlight: "#b45309" }, background: "warm paper white" },
  { id: "technical", name: "Technical Product Walkthrough", description: "Monospace accents, teal highlights, suited to architecture and engineering demos.",
    colors: { bg: "#0a1210", fg: "#e6fff7", accent: "#14b8a6", muted: "#7dd3c0" }, font: "DejaVu Sans Mono", transition: "cut", layout: "contain",
    intro: { style: "title-left", seconds: 3 }, outro: { style: "title-left", seconds: 3, text: "Source & docs linked below" }, caption: { font: "DejaVu Sans Mono", size: 0.038, position: "bottom", box: true, color: "#e6fff7", highlight: "#5eead4" }, background: "dark green-black terminal" },
  { id: "startup-pitch", name: "Startup Pitch", description: "Strong contrast, rose accent, quick fades — for investor and launch videos.",
    colors: { bg: "#14090d", fg: "#fff7f8", accent: "#f43f5e", muted: "#fda4af" }, font: "DejaVu Sans", transition: "fade", layout: "contain",
    intro: { style: "title-center", seconds: 3 }, outro: { style: "title-center", seconds: 4, text: "Let's talk" }, caption: { font: "DejaVu Sans", size: 0.046, position: "bottom", box: true, color: "#ffffff", highlight: "#fda4af" }, background: "dark maroon with rose accent" },
  { id: "tutorial", name: "Educational Tutorial", description: "Friendly blue palette, large readable captions, calm pacing.",
    colors: { bg: "#0c1624", fg: "#eef6ff", accent: "#38bdf8", muted: "#93c5fd" }, font: "DejaVu Sans", transition: "fade", layout: "contain",
    intro: { style: "title-left", seconds: 3 }, outro: { style: "title-left", seconds: 3, text: "Keep building" }, caption: { font: "DejaVu Sans", size: 0.048, position: "bottom", box: true, color: "#ffffff", highlight: "#7dd3fc" }, background: "navy with sky accent" },
];
export const getTemplate = (id) => TEMPLATES.find((t) => t.id === id) || TEMPLATES[0];
export const FONTS = ["DejaVu Sans", "DejaVu Serif", "DejaVu Sans Mono"];
