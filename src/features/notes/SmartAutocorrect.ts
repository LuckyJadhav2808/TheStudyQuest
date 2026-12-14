import { Extension, InputRule } from "@tiptap/core";
import { getCachedSpellchecker, suggestBestAutoFix } from "@/lib/spellcheck";

const SYMBOL_RULES: Array<[RegExp, string]> = [
  [/->$/, "→"],
  [/<-$/, "←"],
  [/=>$/, "⇒"],
  [/!=$/, "≠"],
  [/<=$/, "≤"],
  [/>=$/, "≥"],
  [/--$/, "—"],
];

const TYPO_PAIRS: Array<[string, string]> = [
  ["teh", "the"],
  ["adn", "and"],
  ["wich", "which"],
  ["thier", "their"],
  ["becuase", "because"],
  ["untill", "until"],
  ["recieve", "receive"],
  ["beleive", "believe"],
  ["acheive", "achieve"],
  ["seperate", "separate"],
  ["definately", "definitely"],
  ["occured", "occurred"],
  ["wierd", "weird"],
  ["calender", "calendar"],
  ["commited", "committed"],
  ["enviroment", "environment"],
  ["goverment", "government"],
  ["independant", "independent"],
  ["knowlege", "knowledge"],
  ["neccessary", "necessary"],
  ["occassion", "occasion"],
  ["publically", "publicly"],
  ["refered", "referred"],
  ["tommorow", "tomorrow"],
];

export interface AutoFixEvent {
  from: number;
  to: number;
  original: string;
  replacement: string;
}

export interface SmartAutocorrectOptions {
  onAutoFix?: (event: AutoFixEvent) => void;
}

function symbolRule(find: RegExp, replace: string, notify?: (ev: AutoFixEvent) => void) {
  return new InputRule({
    find,
    handler: ({ state, range, match }) => {
      const raw = match[0] ?? "";
      state.tr.insertText(replace, range.from, range.to);
      if (notify) {
        queueMicrotask(() => notify({ from: range.from, to: range.from + replace.length, original: raw, replacement: replace }));
      }
    },
  });
}

function wordTypoRule(wrong: string, right: string, notify?: (ev: AutoFixEvent) => void) {
  return new InputRule({
    find: new RegExp(`(^|\\s)${wrong}\\s$`),
    handler: ({ state, range, match }) => {
      const prefix = match[1] ?? "";
      const nextText = `${prefix}${right} `;
      state.tr.insertText(nextText, range.from, range.to);
      if (notify) {
        queueMicrotask(() => notify({ from: range.from + prefix.length, to: range.from + prefix.length + right.length, original: wrong, replacement: right }));
      }
    },
  });
}

function dynamicDictionaryRule(notify?: (ev: AutoFixEvent) => void) {
  return new InputRule({
    find: /(^|\s)([A-Za-z]{4,})\s$/,
    handler: ({ state, range, match }) => {
      const checker = getCachedSpellchecker();
      const prefix = match[1] ?? "";
      const word = match[2] ?? "";
      const fixed = suggestBestAutoFix(word, checker);
      if (!fixed) return null;
      const nextText = `${prefix}${fixed} `;
      state.tr.insertText(nextText, range.from, range.to);
      if (notify) {
        queueMicrotask(() => notify({ from: range.from + prefix.length, to: range.from + prefix.length + fixed.length, original: word, replacement: fixed }));
      }
    },
  });
}

export const SmartAutocorrect = Extension.create<SmartAutocorrectOptions>({
  name: "smartAutocorrect",
  addOptions() {
    return { onAutoFix: undefined };
  },
  addInputRules() {
    const notify = this.options.onAutoFix;
    const symbols = SYMBOL_RULES.map(([find, replace]) => symbolRule(find, replace, notify));
    const typos = TYPO_PAIRS.flatMap(([wrong, right]) => {
      const capWrong = wrong[0].toUpperCase() + wrong.slice(1);
      const capRight = right[0].toUpperCase() + right.slice(1);
      return [wordTypoRule(wrong, right, notify), wordTypoRule(capWrong, capRight, notify)];
    });
    return [...symbols, ...typos, dynamicDictionaryRule(notify)];
  },
});
