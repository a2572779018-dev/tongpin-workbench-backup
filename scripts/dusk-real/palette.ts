import postcss from "postcss";
import type { Plugin } from "vite";

// Adapt existing light surfaces at compile time in this preview only. Media,
// canvas, SVG art, charts and the LORA dashboard keep their own palettes.
function tint(literal: string, foreground: boolean) {
  let hex = literal.slice(1);
  if (hex.length < 5) hex = Array.from(hex, (x) => x + x).join("");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const high = Math.max(r, g, b),
    low = Math.min(r, g, b);
  const level = (r * 3 + g * 6 + b) / 10;
  const alpha = hex.slice(6);
  const neutral = high - low < 30;
  if (foreground) {
    if (level > 180) return literal;
    if (neutral) return (level > 76 ? "#aaaab3" : "#f3f3f6") + alpha;
    return "#" + [r, g, b].map((c) => Math.round(139 + 106 * (c / high)).toString(16)).join("") + alpha;
  }
  if (level < 78) return literal;
  if (neutral) return (level > 242 ? "#1c1c20" : level > 200 ? "#242429" : "#303038") + alpha;
  const intensity = Math.min(1, (high - low) / 65);
  return (
    "#" +
    [r, g, b]
      .map((c, i) => Math.round(30 + i * 2 + (intensity * 42 * (c - low)) / (high - low)).toString(16))
      .join("") +
    alpha
  );
}

export function duskPalette(): Plugin {
  return {
    name: "dusk-preview-styles",
    enforce: "pre",
    transform(code, id) {
      const graph = id.endsWith("/src/features/relationship-map/tongpin-theme.css?inline");
      if (
        !graph &&
        !/\/src\/(styles|components\/task-backlog|features\/tongpin-ai\/.+|[^/]+\/[^/]*(?:admin|boss)[^/]*)\.css$/i.test(
          id,
        )
      )
        return;
      const css = postcss.parse(code, { from: id });
      css.walkRules((rule) => {
        if (/lora-|quick-corner|cursor|@|^:root$|\.swatch-|relationship-map-canvas/.test(rule.selector))
          return;
        rule.walkDecls((d) => {
          const prop = d.prop;
          if (graph) {
            if (prop === "box-shadow") {
              d.value = "none";
              return;
            }
            if (prop.startsWith("--") && /text|bronze|oxblood/.test(prop)) {
              d.value = d.value.replace(/#[a-fA-F0-9]{6}/g, (m) => tint(m, true));
              return;
            }
            if (prop === "background" && d.value === "#ffd84d") {
              d.value = "#343451";
              return;
            }
            if (prop === "border-color") {
              d.value = "#ffffff26";
              return;
            }
          }
          if (
            prop === "box-shadow" &&
            !d.value.includes("inset") &&
            /var\(--(tp-ai-|tpq-)?ink\)/.test(d.value)
          ) {
            d.value = "0 4px 18px #0002";
            return;
          }
          if (/^border(?!-radius)/.test(prop)) {
            d.value = d.value.replace(
              /\b[1-5](?:\.5)?px (solid|dashed) (var\(--(?:tp-ai-|tpq-)?ink\)|#[a-fA-F0-9]{3,8})/g,
              "1px $1 #ffffff20",
            );
            return;
          }
          const text =
            prop === "color" ||
            prop === "outline-color" ||
            /-(ink|muted|accent|text|foreground|label)$/.test(prop);
          if (!(
            text ||
            prop === "background" ||
            prop === "background-color" ||
            /^--(?:tp-ai-|tpq-).*(panel|surface|paper|white|bg|yellow)$/.test(prop)
          ))
            return;
          if (/url\(|gradient\(/.test(d.value)) return;
          d.value = d.value.replace(/#[a-fA-F0-9]{3,8}\b/g, (m) => tint(m, text));
          if (!text)
            d.value = d.value
              .replace(/rgba?\(\s*25[0-5],\s*2[345]\d,\s*2\d\d,\s*([\d.]+)\)/g, "rgba(32,32,38,$1)")
              .replace(/^white$/, "#1e1e23");
        });
      });
      return { code: css.toString(), map: null };
    },
  };
}
