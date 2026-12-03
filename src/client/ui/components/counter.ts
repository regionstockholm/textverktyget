export type TextAnalysisResult = {
  characterCount: number;
  lixScore: number;
  wordCount: number;
  sentenceCount: number;
  longWordCount: number;
};

type TextSourceElement = HTMLElement | HTMLTextAreaElement | HTMLInputElement;

const words = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("sv", { granularity: "word" })
  : undefined;
const sentences = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter("sv", { granularity: "sentence" })
  : undefined;
const HAS_WORD = /[\p{L}\p{N}]/u;

function isTextSourceElement(element: unknown): element is TextSourceElement {
  return element instanceof Element;
}

function isNonEmptyId(value: string): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function getElementText(element: TextSourceElement): string {
  return "value" in element ? element.value : element.textContent || "";
}

function formatNumber(value: number): string {
  return value.toLocaleString("sv-SE");
}

function updateDisplayElements(
  charOutputElementId: string,
  lixOutputElementId: string,
  charCount: number,
  lixScore: number,
): void {
  const charOutputElement = document.getElementById(charOutputElementId);
  const lixOutputElement = document.getElementById(lixOutputElementId);

  if (charOutputElement) {
    charOutputElement.textContent = formatNumber(charCount);
  }

  if (lixOutputElement) {
    lixOutputElement.textContent = String(lixScore);
  }
}

export function analyzeText(text: string): TextAnalysisResult {
  const content = text.normalize("NFC").replace(/^[ \t]*(?:[-*•]|\d+[.)])[ \t]+/gm, "• ");
  // Keep hyphenated compounds, genitives like EU:s and times like 13:30 together.
  const wordText = content.replace(/([\p{L}\p{N}])[-‑:](?=[\p{L}\p{N}])/gu, "$1");
  const tokens = words
    ? Array.from(words.segment(wordText)).filter(word => word.isWordLike).map(word => word.segment)
    : wordText.match(/[\p{L}\p{M}\p{N}]+(?:[.’',][\p{L}\p{M}\p{N}]+)*/gu) ?? [];
  const wordCount = tokens.length;
  const longWordCount = tokens.filter(word => (word.match(/\p{L}/gu)?.length ?? 0) > 6).length;

  // shortcut: protect common Swedish abbreviations; use a fuller abbreviation list if more cases skew LIX.
  const sentenceText = content.replace(
    /\b(?:t\.ex|bl\.a|d\.v\.s)\.(?=\s+\p{L})|\b(?:kl|ca|nr|kap)\.(?=\s+\p{N})/giu,
    abbreviation => abbreviation.replace(/\./g, ""),
  );
  let sentenceCount = 0;
  for (const block of sentenceText.split(/\r?\n[ \t]*(?:\r?\n|(?=• ))/)) {
    // A soft line break can wrap a sentence; a new paragraph or list item can end it.
    const body = block.replace(/\s+/g, " ");
    const parts = sentences
      ? Array.from(sentences.segment(body), part => part.segment)
      : body.split(/[.!?…]+(?=\s|$)/u);
    sentenceCount += parts.filter(part => HAS_WORD.test(part)).length;
  }

  const lixScore = wordCount && sentenceCount
    ? Math.round(wordCount / sentenceCount + (longWordCount * 100) / wordCount)
    : 0;
  return {
    characterCount: text.length,
    lixScore,
    wordCount,
    sentenceCount,
    longWordCount,
  };
}

export function initializeTextCounters(
  inputElement: TextSourceElement,
  charOutputElementId: string,
  lixOutputElementId: string,
): boolean {
  if (
    !isTextSourceElement(inputElement) ||
    !isNonEmptyId(charOutputElementId) ||
    !isNonEmptyId(lixOutputElementId)
  ) {
    return false;
  }

  const updateCounts = () => {
    const analysis = analyzeText(getElementText(inputElement));
    updateDisplayElements(
      charOutputElementId,
      lixOutputElementId,
      analysis.characterCount,
      analysis.lixScore,
    );
  };

  inputElement.addEventListener("input", updateCounts);
  inputElement.addEventListener("change", updateCounts);
  updateCounts();

  return true;
}
