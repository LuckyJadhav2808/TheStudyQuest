"use client";

type NerdamerFn = ((expr: string) => { toString: () => string }) & {
  convertFromLaTeX?: (latex: string) => { toString: () => string };
};

let cached: NerdamerFn | null = null;

async function getNerdamer(): Promise<NerdamerFn> {
  if (cached) return cached;
  const mod = (await import("nerdamer")) as unknown as { default?: NerdamerFn };
  cached = (mod.default ?? (mod as unknown as NerdamerFn));
  return cached;
}

function normalizeExpr(raw: string): string {
  return raw
    .replace(/\$+/g, "")
    .replace(/\\cdot/g, "*")
    .replace(/\\times/g, "*")
    .replace(/\\div/g, "/")
    .replace(/(\d)([a-zA-Z(])/g, "$1*$2")
    .trim();
}

/** Computes the derivative d/dx of a math expression offline using nerdamer. */
export async function computeDerivative(expr: string, variable = "x"): Promise<string> {
  const n = await getNerdamer();
  const clean = normalizeExpr(expr);
  return n(`diff(${clean}, ${variable})`).toString();
}

/** Solves or simplifies a LaTeX or plain-text math expression offline. */
export async function solveMathLatex(input: string): Promise<{ result: string; mode: string }> {
  const n = await getNerdamer();
  let expr = input.trim();
  if (expr.includes("\\") && n.convertFromLaTeX) {
    try {
      expr = n.convertFromLaTeX(expr.replace(/\$+/g, "")).toString();
    } catch {
      expr = normalizeExpr(expr);
    }
  } else {
    expr = normalizeExpr(expr);
  }
  if (expr.includes("=")) {
    const varMatch = /[a-zA-Z]/.exec(expr);
    const v = varMatch ? varMatch[0] : "x";
    return { mode: `Solved for ${v}`, result: n(`solve(${expr}, ${v})`).toString() };
  }
  return { mode: "Simplified", result: n(expr).toString() };
}

export function looksLikeMathQuery(prompt: string): boolean {
  const p = prompt.trim().toLowerCase();
  if (/^(solve|simplify|factor|expand|diff|differentiate|derivative|integrate|integral)\b/.test(p)) {
    return true;
  }
  if (/\b(derivative of|integral of|solve for)\b/.test(p)) return true;
  if (/^[0-9a-zA-Z\s+\-*/^().=]+$/.test(p) && /[+\-*/^=]/.test(p) && /\d/.test(p) && p.length <= 80) {
    return true;
  }
  return false;
}

/** Answers natural-language math/calculus prompts 100% offline via nerdamer. */
export async function solveNaturalMathPrompt(prompt: string): Promise<string | null> {
  if (!looksLikeMathQuery(prompt)) return null;
  const n = await getNerdamer();
  const low = prompt.trim().toLowerCase();

  try {
    if (/\b(diff|differentiate|derivative)\b/.test(low)) {
      const expr = normalizeExpr(
        prompt.replace(/^(what is the |find the |compute the )?(derivative|differentiate|diff)( of)?/i, "")
      );
      if (!expr) return null;
      const res = n(`diff(${expr}, x)`).toString();
      return `**Derivative with respect to \`x\`** (offline symbolic solver):\n\n$$\\frac{d}{dx}\\left(${expr}\\right) = ${res}$$`;
    }

    if (/\b(integrate|integral)\b/.test(low)) {
      const expr = normalizeExpr(
        prompt.replace(/^(what is the |find the |compute the )?(integral|integrate)( of)?/i, "")
      );
      if (!expr) return null;
      const res = n(`integrate(${expr}, x)`).toString();
      return `**Indefinite Integral** (offline symbolic solver):\n\n$$\\int (${expr})\\,dx = ${res} + C$$`;
    }

    if (/\bfactor\b/.test(low)) {
      const expr = normalizeExpr(prompt.replace(/^factor( the)?/i, ""));
      const res = n(`factor(${expr})`).toString();
      return `**Factored** (offline symbolic solver):\n\n\`${res}\``;
    }

    if (/\bexpand\b/.test(low)) {
      const expr = normalizeExpr(prompt.replace(/^expand( the)?/i, ""));
      const res = n(`expand(${expr})`).toString();
      return `**Expanded** (offline symbolic solver):\n\n\`${res}\``;
    }

    const stripped = normalizeExpr(prompt.replace(/^(solve|simplify|evaluate|calculate|what is)\b/i, ""));
    if (!stripped) return null;
    if (stripped.includes("=")) {
      const varMatch = /[a-zA-Z]/.exec(stripped);
      const v = varMatch ? varMatch[0] : "x";
      const res = n(`solve(${stripped}, ${v})`).toString();
      return `**Solution for \`${v}\`** (offline symbolic solver):\n\n\`${v} = ${res}\``;
    }
    const res = n(stripped).toString();
    return `**Result** (offline symbolic solver):\n\n\`${stripped} = ${res}\``;
  } catch {
    return null;
  }
}
