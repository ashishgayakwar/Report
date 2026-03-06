function escapeHtml(text) {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatInlineMarkdown(text) {
  const escaped = escapeHtml(text);
  return escaped
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/==(.+?)==/g, "<mark>$1</mark>");
}

function normalizeTableLine(line) {
  const trimmed = line.trim();
  return trimmed.startsWith("|") && trimmed.endsWith("|")
    ? trimmed.slice(1, -1)
    : trimmed;
}

function parseTableRows(lines) {
  return lines.map((line) =>
    normalizeTableLine(line)
      .split("|")
      .map((cell) => cell.trim())
  );
}

function isTableSeparatorRow(cells) {
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function isTableLine(line) {
  const trimmed = line.trim();
  return trimmed.includes("|") && trimmed.startsWith("|") && trimmed.endsWith("|");
}

function toTitleCase(input) {
  return input
    .toLowerCase()
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function mapCalloutTone(label) {
  const value = (label || "").toLowerCase();

  if (
    value.includes("risk") ||
    value.includes("guardrail") ||
    value.includes("warning")
  ) {
    return "risk";
  }

  if (
    value.includes("metric") ||
    value.includes("estimate") ||
    value.includes("north star") ||
    value.includes("kpi")
  ) {
    return "metric";
  }

  if (value.includes("assumption") || value.includes("note")) {
    return "note";
  }

  return "insight";
}

function parseDirectiveStart(line) {
  const match = line.match(
    /^\[\[(TEXT BLOCK|CALLOUT|HIGHLIGHT|CHART)(?::\s*([^\]|]+))?(?:\|\s*(.+))?\]\]$/i
  );
  if (!match) {
    return null;
  }

  return {
    kind: match[1].toUpperCase(),
    arg1: match[2] ? match[2].trim() : "",
    arg2: match[3] ? match[3].trim() : "",
  };
}

function isDirectiveEnd(line, kind) {
  return new RegExp(`^\\[\\[\\/${kind}\\]\\]$`, "i").test(line.trim());
}

function parseSemanticCallout(text) {
  const match = text.match(
    /^(The strategic question|Strategic question|Key takeaway|Recommendation|Final estimate|Final answer|North star|Decision logic|Business impact|Why this matters|Risk|Assumption|Insight|North Star)\s*:\s*(.+)$/i
  );

  if (!match) {
    return null;
  }

  const title = match[1].replace(/^The\s+/i, "").trim();
  return {
    type: "callout",
    tone: mapCalloutTone(title),
    title: toTitleCase(title),
    text: match[2].trim(),
  };
}

function getQuestionFromBullet(item) {
  const withAnswer = item.match(/^\*\*(.+?\?)\*\*\s*\((.+)\)$/);
  if (withAnswer) {
    return { q: withAnswer[1].trim(), a: withAnswer[2].trim() };
  }

  const questionOnly = item.match(/^\*\*(.+?\?)\*\*$/);
  if (questionOnly) {
    return { q: questionOnly[1].trim(), a: "" };
  }

  return null;
}

function normalizeChartType(value) {
  const clean = (value || "").trim().toLowerCase();
  if (!clean) {
    return "bar";
  }

  if (clean.includes("group")) {
    return "grouped-bar";
  }
  if (clean.includes("line") || clean.includes("trend")) {
    return "line";
  }
  if (clean.includes("donut")) {
    return "donut";
  }
  if (clean.includes("pie")) {
    return "pie";
  }
  return "bar";
}

function parseNumericValue(value) {
  if (value === null || value === undefined) {
    return null;
  }

  const raw = String(value).trim();
  if (!raw) {
    return null;
  }

  const text = raw.replace(/,/g, "").replace(/\s+/g, " ");
  if (/^[A-Za-z]/.test(text)) {
    return null;
  }

  const match = text.match(/^[-+]?[\$₹€£]?\s*(\d*\.?\d+)\s*([kKmMbBtT])?\s*%?/);
  if (!match) {
    return null;
  }

  let num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num)) {
    return null;
  }

  const suffix = (match[2] || "").toLowerCase();
  if (suffix === "k") {
    num *= 1_000;
  } else if (suffix === "m") {
    num *= 1_000_000;
  } else if (suffix === "b") {
    num *= 1_000_000_000;
  } else if (suffix === "t") {
    num *= 1_000_000_000_000;
  }

  return text.trim().startsWith("-") ? -Math.abs(num) : num;
}

function splitCsvValues(value) {
  return String(value || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function inferChartFromTableBlock(tableBlock, options = {}) {
  const header = tableBlock?.header || [];
  const rows = tableBlock?.rows || [];
  if (!rows.length || header.length < 2) {
    return null;
  }

  const colCount = Math.max(header.length, ...rows.map((row) => row.length));
  const numericColumns = [];

  for (let col = 0; col < colCount; col += 1) {
    let numericCount = 0;
    rows.forEach((row) => {
      if (parseNumericValue(row[col]) !== null) {
        numericCount += 1;
      }
    });
    if (numericCount >= Math.ceil(rows.length * 0.6)) {
      numericColumns.push(col);
    }
  }

  if (!numericColumns.length) {
    return null;
  }

  let labelIndex = 0;
  if (numericColumns.includes(0) && colCount > 1) {
    const firstNonNumeric = [...Array(colCount).keys()].find((idx) => !numericColumns.includes(idx));
    labelIndex = firstNonNumeric !== undefined ? firstNonNumeric : 0;
  }

  const labels = rows.map((row, idx) => String(row[labelIndex] || `Item ${idx + 1}`).trim());
  if (!labels.length) {
    return null;
  }

  const usableNumericColumns = numericColumns.filter((idx) => idx !== labelIndex);
  if (!usableNumericColumns.length) {
    return null;
  }

  const series = usableNumericColumns.slice(0, 3).map((col, idx) => ({
    name: String(header[col] || `Series ${idx + 1}`).trim(),
    values: rows.map((row) => {
      const parsed = parseNumericValue(row[col]);
      return parsed === null ? 0 : parsed;
    }),
  }));

  if (!series.length) {
    return null;
  }

  const lowerTitle = `${options.sectionTitle || ""} ${header.join(" ")}`.toLowerCase();
  let chartType = "bar";

  if (/month|week|day|year|trend|time|timeline/.test(lowerTitle) || labels.length > 8) {
    chartType = "line";
  } else if (series.length > 1) {
    chartType = "grouped-bar";
  } else {
    const single = series[0].values;
    const sum = single.reduce((acc, value) => acc + Math.abs(value), 0);
    const max = Math.max(...single);
    const isShareLike = max <= 100 && sum > 95 && sum < 105 && labels.length <= 8;
    if (isShareLike || /share|mix|split|distribution|segment/.test(lowerTitle)) {
      chartType = "donut";
    }
  }

  const keywordBoost = /metric|analysis|financial|impact|framework|projection|segment|retention|churn|revenue|growth/.test(
    lowerTitle
  )
    ? 16
    : 0;
  const baselineBoost = /baseline|target|actual|forecast/.test(lowerTitle) ? 12 : 0;
  const score = Math.min(100, 45 + rows.length * 3 + series.length * 7 + keywordBoost + baselineBoost);

  return {
    type: "chart",
    chartType,
    title: options.title || options.sectionTitle || "Chart",
    subtitle: options.subtitle || "Auto-generated from table",
    labels,
    series,
    source: options.source || "auto-table",
    score,
  };
}

function parseExplicitChartDirective(directive, contentLines) {
  const lines = contentLines.map((line) => line.trim()).filter(Boolean);
  if (!lines.length) {
    return null;
  }

  const requestedTypeRaw = String(directive.arg1 || "").trim();
  const requestedType = requestedTypeRaw ? normalizeChartType(requestedTypeRaw) : "";
  const requestedTitle = directive.arg2 || "Chart";
  const rawBody = lines.join("\n").trim();

  if (rawBody.startsWith("{")) {
    try {
      const parsed = JSON.parse(rawBody);
      const labels = Array.isArray(parsed.labels) ? parsed.labels.map((v) => String(v)) : [];
      const series = Array.isArray(parsed.series)
        ? parsed.series
            .map((entry, idx) => ({
              name: String(entry?.name || `Series ${idx + 1}`),
              values: Array.isArray(entry?.values)
                ? entry.values.map((value) => (parseNumericValue(value) ?? 0))
                : [],
            }))
            .filter((entry) => entry.values.length === labels.length && entry.values.length > 0)
        : [];
      if (labels.length && series.length) {
        return {
          type: "chart",
          chartType: normalizeChartType(parsed.chartType || requestedType || "bar"),
          title: parsed.title || requestedTitle,
          subtitle: parsed.subtitle || "Custom chart",
          labels,
          series,
          source: "explicit",
          score: 100,
        };
      }
    } catch (_) {
      // Fall through to non-JSON parsing.
    }
  }

  const tableLines = lines.filter((line) => isTableLine(line));
  if (tableLines.length >= 2) {
    const rows = parseTableRows(tableLines);
    const hasSeparator = rows.length > 1 && isTableSeparatorRow(rows[1]);
    const tableBlock = {
      header: rows[0],
      rows: hasSeparator ? rows.slice(2) : rows.slice(1),
    };
    const inferred = inferChartFromTableBlock(tableBlock, {
      source: "explicit",
      title: requestedTitle,
      subtitle: "Custom chart",
    });
    if (inferred) {
      inferred.chartType = requestedType || inferred.chartType;
      inferred.score = 100;
      return inferred;
    }
  }

  const labels = [];
  const values = [];
  const series = [];

  lines.forEach((line) => {
    if (/^labels\s*:/i.test(line)) {
      labels.push(...splitCsvValues(line.replace(/^labels\s*:/i, "")));
      return;
    }

    if (/^values\s*:/i.test(line)) {
      values.push(
        ...splitCsvValues(line.replace(/^values\s*:/i, "")).map((value) => parseNumericValue(value) ?? 0)
      );
      return;
    }

    if (/^series\s*:/i.test(line)) {
      const body = line.replace(/^series\s*:/i, "").trim();
      const [namePart, valuePart] = body.split(/[|=]/);
      if (valuePart) {
        const sValues = splitCsvValues(valuePart).map((value) => parseNumericValue(value) ?? 0);
        series.push({
          name: (namePart || `Series ${series.length + 1}`).trim(),
          values: sValues,
        });
      }
      return;
    }

    const pair = line.match(/^(.+?)\s*[:=]\s*([-+]?\d*\.?\d+)\s*%?\s*$/);
    if (pair) {
      labels.push(pair[1].trim());
      values.push(parseNumericValue(pair[2]) ?? 0);
    }
  });

  if (labels.length && values.length && !series.length) {
    series.push({
      name: "Value",
      values,
    });
  }

  const validSeries = series.filter((entry) => entry.values.length === labels.length && labels.length > 0);
  if (!labels.length || !validSeries.length) {
    return null;
  }

  return {
    type: "chart",
    chartType: requestedType || "bar",
    title: requestedTitle,
    subtitle: "Custom chart",
    labels,
    series: validSeries,
    source: "explicit",
    score: 100,
  };
}

function parseBlocks(rawLines) {
  const blocks = [];
  const lines = [...rawLines];
  let i = 0;

  while (i < lines.length) {
    const current = lines[i].trim();

    if (!current) {
      i += 1;
      continue;
    }

    const directive = parseDirectiveStart(current);
    if (directive) {
      i += 1;
      const content = [];

      while (i < lines.length && !isDirectiveEnd(lines[i], directive.kind)) {
        content.push(lines[i]);
        i += 1;
      }

      if (i < lines.length && isDirectiveEnd(lines[i], directive.kind)) {
        i += 1;
      }

      if (directive.kind === "CHART") {
        const chartBlock = parseExplicitChartDirective(directive, content);
        if (chartBlock) {
          blocks.push(chartBlock);
        }
        continue;
      }

      const body = content.join(" ").trim();
      if (!body) {
        continue;
      }

      if (directive.kind === "TEXT BLOCK") {
        blocks.push({
          type: "text",
          title: directive.arg1,
          text: body,
          explicit: true,
        });
        continue;
      }

      if (directive.kind === "HIGHLIGHT") {
        blocks.push({
          type: "highlight",
          title: directive.arg1 || "Highlight",
          text: body,
          explicit: true,
        });
        continue;
      }

      const tone = mapCalloutTone(directive.arg1 || directive.arg2 || "insight");
      const title = directive.arg2 || directive.arg1 || "Callout";
      blocks.push({
        type: "callout",
        tone,
        title,
        text: body,
        explicit: true,
      });
      continue;
    }

    const inlineCallout = current.match(
      /^(CALLOUT|INSIGHT|RISK|NOTE|METRIC|NORTH STAR|STRATEGIC QUESTION|KEY TAKEAWAY|RECOMMENDATION|FINAL ESTIMATE|FINAL ANSWER|WHY THIS MATTERS|DECISION LOGIC|BUSINESS IMPACT)\s*:\s*(.+)$/i
    );
    if (inlineCallout) {
      blocks.push({
        type: "callout",
        tone: mapCalloutTone(inlineCallout[1]),
        title: toTitleCase(inlineCallout[1]),
        text: inlineCallout[2].trim(),
      });
      i += 1;
      continue;
    }

    if (/^(?:Q|Question)\s*[:\-]\s*/i.test(current)) {
      const qaItems = [];

      while (i < lines.length) {
        const qLine = lines[i].trim();
        if (!/^(?:Q|Question)\s*[:\-]\s*/i.test(qLine)) {
          break;
        }

        const qText = qLine.replace(/^(?:Q|Question)\s*[:\-]\s*/i, "").trim();
        i += 1;

        let aText = "";
        if (i < lines.length) {
          const maybeA = lines[i].trim();
          if (/^(?:A|Answer)\s*[:\-]\s*/i.test(maybeA)) {
            aText = maybeA.replace(/^(?:A|Answer)\s*[:\-]\s*/i, "").trim();
            i += 1;
          }
        }

        const answerContinuation = [];
        while (i < lines.length) {
          const next = lines[i].trim();
          if (!next) {
            i += 1;
            break;
          }
          if (/^(?:Q|Question|A|Answer)\s*[:\-]\s*/i.test(next)) {
            break;
          }
          if (isTableLine(next) || next.startsWith("- ") || /^\d+[.)]\s+/.test(next)) {
            break;
          }
          answerContinuation.push(next);
          i += 1;
        }

        if (answerContinuation.length) {
          aText = [aText, answerContinuation.join(" ")].filter(Boolean).join(" ");
        }

        qaItems.push({ q: qText, a: aText });
      }

      if (qaItems.length) {
        blocks.push({ type: "qa", items: qaItems });
        continue;
      }
    }

    if (isTableLine(current)) {
      const tableLines = [];
      while (i < lines.length && isTableLine(lines[i].trim())) {
        tableLines.push(lines[i].trim());
        i += 1;
      }

      const rows = parseTableRows(tableLines);
      if (rows.length) {
        const hasSeparator = rows.length > 1 && isTableSeparatorRow(rows[1]);
        const header = rows[0];
        const bodyRows = hasSeparator ? rows.slice(2) : rows.slice(1);

        blocks.push({ type: "table", header, rows: bodyRows });
        continue;
      }
    }

    if (current.startsWith("- ")) {
      const items = [];
      while (i < lines.length && lines[i].trim().startsWith("- ")) {
        items.push(lines[i].trim().slice(2).trim());
        i += 1;
      }

      const qaItems = items.map(getQuestionFromBullet);
      const allAreQA = qaItems.every(Boolean);

      if (allAreQA && qaItems.length) {
        blocks.push({ type: "qa", items: qaItems });
      } else {
        blocks.push({ type: "ul", items });
      }
      continue;
    }

    if (/^\d+[.)]\s+/.test(current)) {
      const items = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+[.)]\s+/, ""));
        i += 1;
      }
      blocks.push({ type: "ol", items });
      continue;
    }

    if (/^\*\*.+\*\*$/.test(current) && !current.includes("?")) {
      blocks.push({ type: "subheading", text: current.replace(/^\*\*|\*\*$/g, "") });
      i += 1;
      continue;
    }

    const paragraphLines = [current];
    i += 1;

    while (i < lines.length) {
      const next = lines[i].trim();
      if (!next) {
        i += 1;
        break;
      }
      if (
        parseDirectiveStart(next) ||
        isTableLine(next) ||
        next.startsWith("- ") ||
        /^\d+[.)]\s+/.test(next) ||
        /^(?:Q|Question|A|Answer)\s*[:\-]\s*/i.test(next) ||
        /^\*\*.+\*\*$/.test(next)
      ) {
        break;
      }
      paragraphLines.push(next);
      i += 1;
    }

    const paragraph = paragraphLines.join(" ").trim();
    if (!paragraph) {
      continue;
    }

    const semanticCallout = parseSemanticCallout(paragraph);
    if (semanticCallout) {
      blocks.push(semanticCallout);
      continue;
    }

    const paragraphType = paragraph.length > 330 ? "text" : "p";
    blocks.push({ type: paragraphType, text: paragraph });
  }

  return blocks;
}

function parseQuestionMeta(titleLine) {
  const numbered = titleLine.match(/^Q(\d+)\s*:\s*(.+)$/i);
  if (numbered) {
    return {
      questionNo: numbered[1].padStart(2, "0"),
      questionText: numbered[2].trim(),
      rawTitle: titleLine,
    };
  }

  const plain = titleLine.match(/^Q\s*:\s*(.+)$/i);
  if (plain) {
    return {
      questionNo: "01",
      questionText: plain[1].trim(),
      rawTitle: titleLine,
    };
  }

  return {
    questionNo: "01",
    questionText: titleLine.trim(),
    rawTitle: titleLine.trim(),
  };
}

function looksLikeSectionHeading(title) {
  const clean = title.trim();
  if (!clean) {
    return false;
  }

  // Numbered list items often contain markdown emphasis and sentence punctuation.
  if (clean.includes("**") || clean.includes("*")) {
    return false;
  }

  if (/[.!?]$/.test(clean)) {
    return false;
  }

  return clean.length <= 95;
}

function detectBrandName(text) {
  const byFor = text.match(/\bfor\s+([A-Z][A-Za-z0-9&.-]+)/);
  if (byFor) {
    return byFor[1];
  }

  const capitalWords = text.match(/\b[A-Z][A-Za-z0-9&.-]+\b/g) || [];
  if (capitalWords.length) {
    return capitalWords[capitalWords.length - 1];
  }

  return "Strategy";
}

function parseSections(text) {
  const lines = text.split(/\r?\n/);
  const explicitTitleLine =
    lines.find((line) => /^Q\d+\s*:/i.test(line.trim())) ||
    lines.find((line) => /^Q\s*:/i.test(line.trim()));
  const titleLine = explicitTitleLine || "Strategy Report";
  const titleMeta = parseQuestionMeta(titleLine.trim());
  const normalizedTitle = titleLine.trim();
  let titleConsumed = false;

  const sections = [];
  let current = null;
  const intro = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();

    if (!titleConsumed && line === normalizedTitle) {
      titleConsumed = true;
      continue;
    }

    if (/^answer\s*:/i.test(line)) {
      continue;
    }

    const sectionMatch = line.match(/^(\d+)\.\s+(.+)$/);
    if (sectionMatch) {
      const candidateOrder = Number(sectionMatch[1]);
      const candidateTitle = sectionMatch[2].trim();
      const isTopLevelSection =
        looksLikeSectionHeading(candidateTitle) &&
        (!current || candidateOrder > current.order);

      if (isTopLevelSection) {
        if (current) {
          sections.push(current);
        }
        current = {
          order: candidateOrder,
          title: candidateTitle,
          raw: [],
        };
        continue;
      }
    }

    if (current) {
      current.raw.push(rawLine);
    } else if (line) {
      intro.push(rawLine);
    }
  }

  if (current) {
    sections.push(current);
  }

  if (!sections.length && intro.length) {
    sections.push({
      order: 1,
      title: "Response",
      raw: intro,
    });
  }

  for (const section of sections) {
    section.blocks = parseBlocks(section.raw);
    delete section.raw;
  }

  return {
    title: titleMeta.rawTitle,
    questionNo: titleMeta.questionNo,
    questionText: titleMeta.questionText,
    brand: detectBrandName(titleMeta.questionText),
    hasExplicitTitle: Boolean(explicitTitleLine),
    sections,
  };
}

function inferMetaFromFileName(fileName) {
  const cleanName = fileName.replace(/^.*[\\/]/, "").replace(/\.txt$/i, "");
  const numberMatch = cleanName.match(/(\d+)/);
  const number = numberMatch ? Number(numberMatch[1]) : 1;

  return {
    questionNo: String(number).padStart(2, "0"),
    questionText: `Question ${number}`,
    brand: cleanName.toLowerCase().includes("swiggy") ? "Swiggy" : "Strategy",
  };
}

function trimChartTitle(text, maxLength = 88) {
  const value = String(text || "").trim();
  if (!value) {
    return "Chart";
  }
  if (value.length <= maxLength) {
    return value;
  }
  return `${value.slice(0, maxLength - 1).trim()}...`;
}

function buildAutoChartTitle(sectionTitle, tableBlock) {
  const cleanSectionTitle = String(sectionTitle || "").trim() || "Analysis";
  const metrics = (tableBlock?.header || []).slice(1).map((item) => String(item || "").trim()).filter(Boolean);

  if (!metrics.length) {
    return trimChartTitle(cleanSectionTitle);
  }

  if (metrics.length === 1) {
    return trimChartTitle(`${cleanSectionTitle}: ${metrics[0]}`);
  }

  return trimChartTitle(`${cleanSectionTitle}: ${metrics[0]} vs ${metrics[1]}`);
}

function scoreAutoChartCandidate(chartBlock, section, tableBlock, reportContext, deckSize) {
  const rows = tableBlock?.rows || [];
  const header = tableBlock?.header || [];
  const rowCount = rows.length;
  const colCount = Math.max(header.length, ...rows.map((row) => row.length), 0);
  const seriesCount = chartBlock?.series?.length || 0;
  const labelsCount = chartBlock?.labels?.length || 0;

  let score = Number.isFinite(chartBlock?.score) ? chartBlock.score : 60;
  const signalBlob = `${reportContext?.questionText || ""} ${section?.title || ""} ${header.join(" ")}`.toLowerCase();

  if (
    /metric|kpi|analysis|financial|finance|impact|framework|projection|estimate|target|baseline|actual|forecast|retention|churn|revenue|growth|adoption|conversion|segment|market|share|cost/.test(
      signalBlob
    )
  ) {
    score += 12;
  }

  if (/clarifying|question|context|approach|assumption/.test(signalBlob)) {
    score -= 8;
  }

  if (rowCount >= 3 && rowCount <= 14) {
    score += 6;
  }
  if (rowCount <= 1) {
    score -= 32;
  } else if (rowCount === 2) {
    score -= 14;
  } else if (rowCount > 18) {
    score -= 12;
  }

  if (colCount > 6) {
    score -= 8;
  } else if (colCount >= 3 && colCount <= 5) {
    score += 4;
  }

  if (seriesCount > 1 && chartBlock.chartType === "grouped-bar") {
    score += 5;
  }

  if (chartBlock.chartType === "line" && labelsCount >= 5) {
    score += 4;
  }

  if (chartBlock.chartType === "donut" && labelsCount > 8) {
    score -= 12;
  }

  if (deckSize >= 10) {
    score -= 3;
  }
  if (deckSize >= 24) {
    score -= 4;
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

function collectAutoChartCandidates(loaded) {
  const candidates = [];
  const deckSize = loaded.length;

  loaded.forEach((entry, reportIndex) => {
    const parsed = entry.parsed;
    parsed.sections.forEach((section, sectionIndex) => {
      const sectionHasExplicitChart = section.blocks.some(
        (block) => block.type === "chart" && block.source === "explicit"
      );

      if (sectionHasExplicitChart) {
        return;
      }

      section.blocks.forEach((block, blockIndex) => {
        if (block.type !== "table") {
          return;
        }

        const inferred = inferChartFromTableBlock(block, {
          sectionTitle: section.title,
          title: buildAutoChartTitle(section.title, block),
          subtitle: "Auto-generated from table",
          source: "auto-table",
        });

        if (!inferred) {
          return;
        }

        const scored = scoreAutoChartCandidate(inferred, section, block, parsed, deckSize);
        if (scored <= 0) {
          return;
        }

        inferred.score = scored;
        inferred.autoGenerated = true;

        candidates.push({
          reportIndex,
          sectionIndex,
          blockIndex,
          questionNo: parsed.questionNo,
          score: scored,
          chartBlock: inferred,
        });
      });
    });
  });

  return candidates;
}

function selectAutoChartCandidates(candidates, loaded, options = {}) {
  if (!candidates.length) {
    return [];
  }

  const deckSize = loaded.length;
  const perQuestionCap =
    Number.isFinite(options.perQuestionCap) && options.perQuestionCap > 0
      ? Math.floor(options.perQuestionCap)
      : deckSize >= 40
        ? 1
        : deckSize >= 12
          ? 2
          : deckSize >= 6
            ? 3
            : 4;
  const perSectionCap =
    Number.isFinite(options.perSectionCap) && options.perSectionCap > 0
      ? Math.floor(options.perSectionCap)
      : 1;
  const minScore =
    Number.isFinite(options.minScore) && options.minScore > 0
      ? options.minScore
      : deckSize >= 12
        ? 70
        : 64;
  const globalCap =
    Number.isFinite(options.globalCap) && options.globalCap > 0
      ? Math.floor(options.globalCap)
      : Math.min(candidates.length, Math.max(8, perQuestionCap * deckSize));

  const ranked = [...candidates].sort((a, b) => {
    if (b.score !== a.score) {
      return b.score - a.score;
    }
    if (a.reportIndex !== b.reportIndex) {
      return a.reportIndex - b.reportIndex;
    }
    if (a.sectionIndex !== b.sectionIndex) {
      return a.sectionIndex - b.sectionIndex;
    }
    return a.blockIndex - b.blockIndex;
  });

  const selected = [];
  const sectionCounts = new Map();
  const questionCounts = new Map();

  for (const candidate of ranked) {
    if (candidate.score < minScore) {
      continue;
    }
    if (selected.length >= globalCap) {
      break;
    }

    const sectionKey = `${candidate.reportIndex}:${candidate.sectionIndex}`;
    const questionKey = String(candidate.reportIndex);
    const currentSectionCount = sectionCounts.get(sectionKey) || 0;
    const currentQuestionCount = questionCounts.get(questionKey) || 0;

    if (currentSectionCount >= perSectionCap) {
      continue;
    }
    if (currentQuestionCount >= perQuestionCap) {
      continue;
    }

    selected.push(candidate);
    sectionCounts.set(sectionKey, currentSectionCount + 1);
    questionCounts.set(questionKey, currentQuestionCount + 1);
  }

  return selected;
}

function insertAutoCharts(loaded, placements) {
  if (!placements.length) {
    return;
  }

  const bySection = new Map();
  placements.forEach((placement) => {
    const key = `${placement.reportIndex}:${placement.sectionIndex}`;
    if (!bySection.has(key)) {
      bySection.set(key, []);
    }
    bySection.get(key).push(placement);
  });

  bySection.forEach((items, key) => {
    const [reportIndexRaw, sectionIndexRaw] = key.split(":");
    const reportIndex = Number(reportIndexRaw);
    const sectionIndex = Number(sectionIndexRaw);
    const section = loaded[reportIndex]?.parsed?.sections?.[sectionIndex];
    if (!section) {
      return;
    }

    const sortedByBlockDesc = [...items].sort((a, b) => b.blockIndex - a.blockIndex);
    sortedByBlockDesc.forEach((item) => {
      const chartBlock = {
        ...item.chartBlock,
        source: "auto-table",
        autoGenerated: true,
        placementScore: item.score,
      };
      const insertAt = Math.min(section.blocks.length, item.blockIndex + 1);
      section.blocks.splice(insertAt, 0, chartBlock);
    });
  });
}

function applyAutoChartsAcrossDecks(loaded, options = {}) {
  const candidates = collectAutoChartCandidates(loaded);
  const selected = selectAutoChartCandidates(candidates, loaded, options);
  insertAutoCharts(loaded, selected);

  return {
    candidates: candidates.length,
    selected: selected.length,
  };
}

function estimateSectionWeight(section) {
  let weight = 1.5;

  section.blocks.forEach((block) => {
    if (block.type === "p" || block.type === "text") {
      weight += Math.max(1, Math.ceil((block.text || "").length / 430));
      return;
    }

    if (block.type === "subheading") {
      weight += 0.7;
      return;
    }

    if (block.type === "ul" || block.type === "ol") {
      weight += Math.max(1.2, (block.items || []).length * 0.55);
      return;
    }

    if (block.type === "qa") {
      weight += Math.max(1.6, (block.items || []).length * 0.75);
      return;
    }

    if (block.type === "table") {
      weight += Math.max(2.4, ((block.rows || []).length + 1) * 0.62);
      return;
    }

    if (block.type === "chart") {
      weight += Math.max(2.9, (block.labels || []).length > 8 ? 3.6 : 3.1);
      return;
    }

    if (block.type === "callout") {
      weight += 1.4;
    }
  });

  return weight;
}

function markPrintBreaks(sections) {
  const pageCapacity = 15.5;
  let used = 0;

  sections.forEach((section, index) => {
    const sectionWeight = estimateSectionWeight(section);
    const remaining = pageCapacity - used;
    const shouldBreak =
      index > 0 &&
      remaining < 2.8 &&
      sectionWeight > 3.5 &&
      used > pageCapacity * 0.75;

    section.printBreakBefore = shouldBreak;
    used = shouldBreak ? sectionWeight : used + sectionWeight;

    if (used > pageCapacity * 1.35) {
      used = pageCapacity;
    }
  });
}

function cardElement(className = "card") {
  const card = document.createElement("article");
  card.className = className;
  return card;
}

function renderParagraph(block, isLead) {
  if (block.type === "text") {
    const card = cardElement("card text-block");

    if (block.title) {
      const title = document.createElement("h4");
      title.className = "text-title";
      title.innerHTML = formatInlineMarkdown(block.title);
      card.appendChild(title);
    }

    const p = document.createElement("p");
    p.innerHTML = formatInlineMarkdown(block.text);
    card.appendChild(p);
    return card;
  }

  const p = document.createElement("p");
  p.className = `body-paragraph${isLead ? " lead-paragraph" : ""}`;
  p.innerHTML = formatInlineMarkdown(block.text);
  return p;
}

function renderList(items, ordered = false, cardMode = false) {
  const list = document.createElement(ordered ? "ol" : "ul");
  list.className = "list-block";

  items.forEach((item) => {
    const li = document.createElement("li");
    li.innerHTML = formatInlineMarkdown(item);
    list.appendChild(li);
  });

  if (!cardMode) {
    return list;
  }

  const card = cardElement("card list-card");
  card.appendChild(list);
  return card;
}

function renderTable(block) {
  const card = cardElement("card table-card");
  const wrap = document.createElement("div");
  wrap.className = "table-wrap";

  const table = document.createElement("table");
  table.className = "data-table";

  if (block.header && block.header.length) {
    const thead = document.createElement("thead");
    const tr = document.createElement("tr");
    block.header.forEach((cell) => {
      const th = document.createElement("th");
      th.innerHTML = formatInlineMarkdown(cell);
      tr.appendChild(th);
    });
    thead.appendChild(tr);
    table.appendChild(thead);
  }

  const tbody = document.createElement("tbody");
  block.rows.forEach((row) => {
    const tr = document.createElement("tr");
    row.forEach((cell) => {
      const td = document.createElement("td");
      td.innerHTML = formatInlineMarkdown(cell);
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
  table.appendChild(tbody);

  wrap.appendChild(table);
  card.appendChild(wrap);
  return card;
}

const CHART_COLORS = ["#3557c4", "#1d8df2", "#2f9f61", "#f2994a", "#d64545", "#7c63d9"];

function createSvgNode(tag, attrs = {}, textContent = null) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attrs).forEach(([key, value]) => {
    node.setAttribute(key, String(value));
  });
  if (textContent !== null && textContent !== undefined) {
    node.textContent = String(textContent);
  }
  return node;
}

function chartColor(index) {
  return CHART_COLORS[index % CHART_COLORS.length];
}

function formatChartNumber(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return "";
  }
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) {
    return `${(num / 1_000_000_000).toFixed(abs >= 10_000_000_000 ? 0 : 1)}B`;
  }
  if (abs >= 1_000_000) {
    return `${(num / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  }
  if (abs >= 1_000) {
    return `${(num / 1_000).toFixed(abs >= 10_000 ? 0 : 1)}K`;
  }
  if (abs >= 100 || Number.isInteger(num)) {
    return String(Math.round(num));
  }
  if (abs >= 10) {
    return num.toFixed(1);
  }
  return num.toFixed(2).replace(/\.?0+$/, "");
}

function shortenChartLabel(label, maxLength = 16) {
  const text = String(label || "").trim();
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, maxLength - 1).trim()}...`;
}

function computeChartRange(values) {
  const nums = values.filter((value) => Number.isFinite(value));
  if (!nums.length) {
    return { min: 0, max: 1 };
  }

  let min = Math.min(...nums, 0);
  let max = Math.max(...nums, 0);
  if (min === max) {
    if (max === 0) {
      max = 1;
    } else if (max > 0) {
      min = 0;
    } else {
      max = 0;
    }
  }
  return { min, max };
}

function appendYAxis(svg, margin, chartWidth, chartHeight, minValue, maxValue) {
  const tickCount = 4;
  const range = maxValue - minValue || 1;
  const yFor = (value) => margin.top + ((maxValue - value) / range) * chartHeight;

  for (let i = 0; i <= tickCount; i += 1) {
    const ratio = i / tickCount;
    const y = margin.top + ratio * chartHeight;
    const tickValue = maxValue - ratio * range;
    svg.appendChild(
      createSvgNode("line", {
        x1: margin.left,
        y1: y,
        x2: margin.left + chartWidth,
        y2: y,
        class: "chart-grid-line",
      })
    );
    svg.appendChild(
      createSvgNode(
        "text",
        {
          x: margin.left - 8,
          y: y + 3,
          "text-anchor": "end",
          class: "chart-tick",
        },
        formatChartNumber(tickValue)
      )
    );
  }

  svg.appendChild(
    createSvgNode("line", {
      x1: margin.left,
      y1: margin.top,
      x2: margin.left,
      y2: margin.top + chartHeight,
      class: "chart-axis",
    })
  );

  return yFor;
}

function pointsToPath(points) {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(" ");
}

function buildBarChartSvg(block) {
  const labels = (block.labels || []).map((item) => String(item));
  const values = (block.series?.[0]?.values || []).map((value) => parseNumericValue(value) ?? 0);
  const width = 820;
  const height = 300;
  const margin = { top: 22, right: 14, bottom: labels.length > 8 ? 62 : 46, left: 54 };
  const chartWidth = width - margin.left - margin.right;
  const chartHeight = height - margin.top - margin.bottom;
  const svg = createSvgNode("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "chart-svg",
    role: "img",
    "aria-label": block.title || "Bar chart",
    preserveAspectRatio: "xMidYMid meet",
  });

  const { min, max } = computeChartRange(values);
  const yFor = appendYAxis(svg, margin, chartWidth, chartHeight, min, max);
  const zeroY = yFor(0);

  svg.appendChild(
    createSvgNode("line", {
      x1: margin.left,
      y1: zeroY,
      x2: margin.left + chartWidth,
      y2: zeroY,
      class: "chart-axis chart-axis-baseline",
    })
  );

  const count = Math.max(1, labels.length);
  const band = chartWidth / count;
  const barWidth = Math.max(8, Math.min(42, band * 0.64));

  labels.forEach((label, index) => {
    const value = values[index] ?? 0;
    const barX = margin.left + index * band + (band - barWidth) / 2;
    const yValue = yFor(value);
    const barY = Math.min(zeroY, yValue);
    const barHeight = Math.max(1, Math.abs(zeroY - yValue));

    svg.appendChild(
      createSvgNode("rect", {
        x: barX,
        y: barY,
        width: barWidth,
        height: barHeight,
        rx: 2.4,
        fill: chartColor(0),
        class: `chart-bar ${value < 0 ? "is-negative" : "is-positive"}`,
      })
    );

    if (labels.length <= 10) {
      svg.appendChild(
        createSvgNode(
          "text",
          {
            x: barX + barWidth / 2,
            y: barY - 5,
            "text-anchor": "middle",
            class: "chart-value",
          },
          formatChartNumber(value)
        )
      );
    }

    const labelX = margin.left + index * band + band / 2;
    const labelY = margin.top + chartHeight + 16;
    const labelNode = createSvgNode(
      "text",
      {
        x: labelX,
        y: labelY,
        class: "chart-label",
      },
      shortenChartLabel(label, labels.length > 10 ? 12 : 16)
    );

    if (labels.length > 8) {
      labelNode.setAttribute("text-anchor", "end");
      labelNode.setAttribute("transform", `rotate(-28 ${labelX} ${labelY})`);
    } else {
      labelNode.setAttribute("text-anchor", "middle");
    }

    svg.appendChild(labelNode);
  });

  return {
    svg,
    legend: [
      {
        color: chartColor(0),
        label: block.series?.[0]?.name || "Value",
      },
    ],
  };
}

function buildGroupedBarChartSvg(block) {
  const labels = (block.labels || []).map((item) => String(item));
  const series = (block.series || []).slice(0, 4).map((entry, index) => ({
    name: String(entry?.name || `Series ${index + 1}`),
    values: Array.isArray(entry?.values)
      ? entry.values.map((value) => parseNumericValue(value) ?? 0)
      : [],
  }));

  if (series.length <= 1) {
    return buildBarChartSvg({
      ...block,
      series: series.length ? series : [{ name: "Value", values: [] }],
    });
  }

  const width = 820;
  const height = 310;
  const margin = { top: 22, right: 14, bottom: labels.length > 8 ? 62 : 46, left: 56 };
  const chartWidth = width - margin.left - margin.right;
  const chartHeight = height - margin.top - margin.bottom;
  const svg = createSvgNode("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "chart-svg",
    role: "img",
    "aria-label": block.title || "Grouped bar chart",
    preserveAspectRatio: "xMidYMid meet",
  });

  const allValues = series.flatMap((entry) => entry.values);
  const { min, max } = computeChartRange(allValues);
  const yFor = appendYAxis(svg, margin, chartWidth, chartHeight, min, max);
  const zeroY = yFor(0);

  svg.appendChild(
    createSvgNode("line", {
      x1: margin.left,
      y1: zeroY,
      x2: margin.left + chartWidth,
      y2: zeroY,
      class: "chart-axis chart-axis-baseline",
    })
  );

  const labelCount = Math.max(1, labels.length);
  const band = chartWidth / labelCount;
  const groupWidth = band * 0.8;
  const gap = Math.max(2, groupWidth * 0.05);
  const barWidth = Math.max(4, (groupWidth - gap * (series.length - 1)) / series.length);

  labels.forEach((label, index) => {
    const startX = margin.left + index * band + (band - groupWidth) / 2;

    series.forEach((entry, seriesIndex) => {
      const value = entry.values[index] ?? 0;
      const yValue = yFor(value);
      const barX = startX + seriesIndex * (barWidth + gap);
      const barY = Math.min(zeroY, yValue);
      const barHeight = Math.max(1, Math.abs(zeroY - yValue));

      svg.appendChild(
        createSvgNode("rect", {
          x: barX,
          y: barY,
          width: barWidth,
          height: barHeight,
          rx: 2,
          fill: chartColor(seriesIndex),
          class: "chart-bar",
        })
      );
    });

    const labelX = margin.left + index * band + band / 2;
    const labelY = margin.top + chartHeight + 16;
    const labelNode = createSvgNode(
      "text",
      {
        x: labelX,
        y: labelY,
        class: "chart-label",
      },
      shortenChartLabel(label, labels.length > 10 ? 12 : 15)
    );

    if (labels.length > 8) {
      labelNode.setAttribute("text-anchor", "end");
      labelNode.setAttribute("transform", `rotate(-28 ${labelX} ${labelY})`);
    } else {
      labelNode.setAttribute("text-anchor", "middle");
    }

    svg.appendChild(labelNode);
  });

  return {
    svg,
    legend: series.map((entry, index) => ({
      color: chartColor(index),
      label: entry.name,
    })),
  };
}

function buildLineChartSvg(block) {
  const labels = (block.labels || []).map((item) => String(item));
  const series = (block.series || []).slice(0, 4).map((entry, index) => ({
    name: String(entry?.name || `Series ${index + 1}`),
    values: Array.isArray(entry?.values)
      ? entry.values.map((value) => parseNumericValue(value) ?? 0)
      : [],
  }));

  if (!series.length) {
    return buildBarChartSvg({
      ...block,
      chartType: "bar",
      series: [{ name: "Value", values: [] }],
    });
  }

  const width = 820;
  const height = 300;
  const margin = { top: 22, right: 14, bottom: labels.length > 12 ? 58 : 44, left: 56 };
  const chartWidth = width - margin.left - margin.right;
  const chartHeight = height - margin.top - margin.bottom;
  const svg = createSvgNode("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "chart-svg",
    role: "img",
    "aria-label": block.title || "Line chart",
    preserveAspectRatio: "xMidYMid meet",
  });

  const allValues = series.flatMap((entry) => entry.values);
  const { min, max } = computeChartRange(allValues);
  const yFor = appendYAxis(svg, margin, chartWidth, chartHeight, min, max);
  const xCount = Math.max(1, labels.length);
  const xFor = (index) =>
    xCount === 1
      ? margin.left + chartWidth / 2
      : margin.left + (index / (xCount - 1)) * chartWidth;

  svg.appendChild(
    createSvgNode("line", {
      x1: margin.left,
      y1: margin.top + chartHeight,
      x2: margin.left + chartWidth,
      y2: margin.top + chartHeight,
      class: "chart-axis chart-axis-baseline",
    })
  );

  const labelStep = labels.length > 12 ? Math.ceil(labels.length / 8) : 1;
  labels.forEach((label, index) => {
    if (index % labelStep !== 0 && index !== labels.length - 1) {
      return;
    }

    const labelX = xFor(index);
    const labelY = margin.top + chartHeight + 16;
    svg.appendChild(
      createSvgNode(
        "text",
        {
          x: labelX,
          y: labelY,
          "text-anchor": "middle",
          class: "chart-label",
        },
        shortenChartLabel(label, labels.length > 14 ? 10 : 13)
      )
    );
  });

  series.forEach((entry, seriesIndex) => {
    const points = labels.map((_, index) => ({
      x: xFor(index),
      y: yFor(entry.values[index] ?? 0),
      value: entry.values[index] ?? 0,
    }));

    svg.appendChild(
      createSvgNode("path", {
        d: pointsToPath(points),
        class: "chart-line",
        stroke: chartColor(seriesIndex),
        "stroke-width": 2.3,
        fill: "none",
      })
    );

    if (labels.length <= 24) {
      points.forEach((point) => {
        svg.appendChild(
          createSvgNode("circle", {
            cx: point.x,
            cy: point.y,
            r: 2.8,
            fill: chartColor(seriesIndex),
            class: "chart-point",
          })
        );
      });
    }
  });

  return {
    svg,
    legend: series.map((entry, index) => ({
      color: chartColor(index),
      label: entry.name,
    })),
  };
}

function polarToCartesian(cx, cy, radius, angleInDegrees) {
  const radians = ((angleInDegrees - 90) * Math.PI) / 180;
  return {
    x: cx + radius * Math.cos(radians),
    y: cy + radius * Math.sin(radians),
  };
}

function describeDonutArc(cx, cy, outerRadius, innerRadius, startAngle, endAngle) {
  const outerStart = polarToCartesian(cx, cy, outerRadius, startAngle);
  const outerEnd = polarToCartesian(cx, cy, outerRadius, endAngle);
  const innerStart = polarToCartesian(cx, cy, innerRadius, startAngle);
  const innerEnd = polarToCartesian(cx, cy, innerRadius, endAngle);
  const largeArcFlag = endAngle - startAngle > 180 ? 1 : 0;

  return [
    `M ${outerStart.x} ${outerStart.y}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArcFlag} 1 ${outerEnd.x} ${outerEnd.y}`,
    `L ${innerEnd.x} ${innerEnd.y}`,
    `A ${innerRadius} ${innerRadius} 0 ${largeArcFlag} 0 ${innerStart.x} ${innerStart.y}`,
    "Z",
  ].join(" ");
}

function describePieSlice(cx, cy, radius, startAngle, endAngle) {
  const start = polarToCartesian(cx, cy, radius, startAngle);
  const end = polarToCartesian(cx, cy, radius, endAngle);
  const largeArcFlag = endAngle - startAngle > 180 ? 1 : 0;

  return [
    `M ${cx} ${cy}`,
    `L ${start.x} ${start.y}`,
    `A ${radius} ${radius} 0 ${largeArcFlag} 1 ${end.x} ${end.y}`,
    "Z",
  ].join(" ");
}

function compressDonutSegments(labels, values, maxSegments = 8) {
  const pairs = labels
    .map((label, index) => ({
      label: String(label),
      value: Math.abs(parseNumericValue(values[index]) ?? 0),
    }))
    .filter((item) => item.value > 0);

  if (pairs.length <= maxSegments) {
    return pairs;
  }

  const sorted = [...pairs].sort((a, b) => b.value - a.value);
  const keepCount = Math.max(3, maxSegments - 1);
  const kept = sorted.slice(0, keepCount);
  const otherValue = sorted.slice(keepCount).reduce((acc, item) => acc + item.value, 0);
  if (otherValue > 0) {
    kept.push({ label: "Others", value: otherValue });
  }
  return kept;
}

function buildDonutChartSvg(block) {
  const labels = (block.labels || []).map((item) => String(item));
  const values = (block.series?.[0]?.values || []).map((value) => parseNumericValue(value) ?? 0);
  const segments = compressDonutSegments(labels, values, 8);
  const total = segments.reduce((sum, item) => sum + item.value, 0);

  if (!segments.length || total <= 0) {
    return buildBarChartSvg({
      ...block,
      chartType: "bar",
      series: [{ name: block.series?.[0]?.name || "Value", values }],
    });
  }

  const width = 820;
  const height = 300;
  const svg = createSvgNode("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "chart-svg",
    role: "img",
    "aria-label": block.title || "Donut chart",
    preserveAspectRatio: "xMidYMid meet",
  });

  const centerX = 255;
  const centerY = 150;
  const outerRadius = 98;
  const innerRadius = 56;

  let startAngle = -90;
  const legend = [];
  segments.forEach((segment, index) => {
    const sweep = (segment.value / total) * 360;
    const endAngle = startAngle + sweep;
    const color = chartColor(index);
    const arcPath = describeDonutArc(centerX, centerY, outerRadius, innerRadius, startAngle, endAngle);
    svg.appendChild(
      createSvgNode("path", {
        d: arcPath,
        fill: color,
        stroke: "#ffffff",
        "stroke-width": 1.5,
        class: "chart-donut-segment",
      })
    );

    legend.push({
      color,
      label: segment.label,
      value: `${formatChartNumber(segment.value)} (${((segment.value / total) * 100).toFixed(1)}%)`,
    });
    startAngle = endAngle;
  });

  svg.appendChild(
    createSvgNode(
      "text",
      {
        x: centerX,
        y: centerY - 2,
        "text-anchor": "middle",
        class: "chart-center-label",
      },
      "Total"
    )
  );
  svg.appendChild(
    createSvgNode(
      "text",
      {
        x: centerX,
        y: centerY + 20,
        "text-anchor": "middle",
        class: "chart-center-value",
      },
      formatChartNumber(total)
    )
  );

  return { svg, legend };
}

function buildPieChartSvg(block) {
  const labels = (block.labels || []).map((item) => String(item));
  const values = (block.series?.[0]?.values || []).map((value) => parseNumericValue(value) ?? 0);
  const segments = compressDonutSegments(labels, values, 8);
  const total = segments.reduce((sum, item) => sum + item.value, 0);

  if (!segments.length || total <= 0) {
    return buildBarChartSvg({
      ...block,
      chartType: "bar",
      series: [{ name: block.series?.[0]?.name || "Value", values }],
    });
  }

  const width = 820;
  const height = 300;
  const svg = createSvgNode("svg", {
    viewBox: `0 0 ${width} ${height}`,
    class: "chart-svg",
    role: "img",
    "aria-label": block.title || "Pie chart",
    preserveAspectRatio: "xMidYMid meet",
  });

  const centerX = 255;
  const centerY = 150;
  const radius = 98;

  let startAngle = -90;
  const legend = [];
  segments.forEach((segment, index) => {
    const sweep = (segment.value / total) * 360;
    const endAngle = startAngle + sweep;
    const color = chartColor(index);
    const slicePath = describePieSlice(centerX, centerY, radius, startAngle, endAngle);
    svg.appendChild(
      createSvgNode("path", {
        d: slicePath,
        fill: color,
        stroke: "#ffffff",
        "stroke-width": 1.5,
        class: "chart-pie-segment",
      })
    );

    legend.push({
      color,
      label: segment.label,
      value: `${formatChartNumber(segment.value)} (${((segment.value / total) * 100).toFixed(1)}%)`,
    });
    startAngle = endAngle;
  });

  return { svg, legend };
}

function buildChartSvg(block) {
  const chartType = normalizeChartType(block.chartType);
  if (chartType === "line") {
    return buildLineChartSvg(block);
  }
  if (chartType === "grouped-bar") {
    return buildGroupedBarChartSvg(block);
  }
  if (chartType === "donut") {
    return buildDonutChartSvg(block);
  }
  if (chartType === "pie") {
    return buildPieChartSvg(block);
  }
  return buildBarChartSvg(block);
}

function renderChartLegend(items) {
  if (!items || !items.length) {
    return null;
  }

  const legend = document.createElement("ul");
  legend.className = "chart-legend";

  items.forEach((item) => {
    const li = document.createElement("li");
    li.className = "chart-legend-item";

    const swatch = document.createElement("span");
    swatch.className = "chart-legend-swatch";
    swatch.style.backgroundColor = item.color || "#3557c4";

    const label = document.createElement("span");
    label.className = "chart-legend-label";
    label.textContent = item.label || "";

    li.appendChild(swatch);
    li.appendChild(label);

    if (item.value) {
      const value = document.createElement("span");
      value.className = "chart-legend-value";
      value.textContent = item.value;
      li.appendChild(value);
    }

    legend.appendChild(li);
  });

  return legend;
}

function renderChart(block) {
  const type = normalizeChartType(block.chartType);
  const sourceClass = block.source === "explicit" ? "chart-explicit" : "chart-auto";
  const card = cardElement(`card chart-card chart-${type} ${sourceClass}`);

  if (block.title) {
    const title = document.createElement("p");
    title.className = "chart-title";
    title.innerHTML = formatInlineMarkdown(block.title);
    card.appendChild(title);
  }

  if (block.subtitle) {
    const subtitle = document.createElement("p");
    subtitle.className = "chart-subtitle";
    subtitle.textContent = block.subtitle;
    card.appendChild(subtitle);
  }

  const plot = document.createElement("div");
  plot.className = "chart-plot";
  const visual = buildChartSvg(block);
  plot.appendChild(visual.svg);
  card.appendChild(plot);

  const legend = renderChartLegend(visual.legend);
  if (legend) {
    card.appendChild(legend);
  }

  return card;
}

function renderQA(block) {
  const card = cardElement("card qa-card");
  block.items.forEach((item) => {
    const qa = document.createElement("div");
    qa.className = "qa-item";

    const q = document.createElement("p");
    q.className = "qa-question";
    q.innerHTML = `<span>Q</span>${formatInlineMarkdown(item.q)}`;

    qa.appendChild(q);

    if (item.a) {
      const a = document.createElement("p");
      a.className = "qa-answer";
      a.innerHTML = `<span>A</span>${formatInlineMarkdown(item.a)}`;
      qa.appendChild(a);
    }

    card.appendChild(qa);
  });

  return card;
}

function renderCallout(block) {
  const tone = block.tone || "insight";
  const card = cardElement(`card callout tone-${tone}`);

  if (block.title) {
    const heading = document.createElement("p");
    heading.className = "callout-title";
    heading.innerHTML = formatInlineMarkdown(block.title);
    card.appendChild(heading);
  }

  const content = document.createElement("p");
  content.className = "callout-text";
  content.innerHTML = formatInlineMarkdown(block.text);
  card.appendChild(content);

  return card;
}

function renderHighlight(block) {
  const card = cardElement("card highlight-block");

  if (block.title) {
    const heading = document.createElement("p");
    heading.className = "highlight-title";
    heading.innerHTML = formatInlineMarkdown(block.title);
    card.appendChild(heading);
  }

  const content = document.createElement("p");
  content.className = "highlight-text";
  content.innerHTML = formatInlineMarkdown(block.text);
  card.appendChild(content);

  return card;
}

function renderSection(root, section, index) {
  const template = document.getElementById("panel-template");
  const panel = template.content.firstElementChild.cloneNode(true);
  panel.style.setProperty("--delay", `${120 + index * 70}ms`);
  if (section.printBreakBefore) {
    panel.classList.add("print-break-before");
  }

  panel.querySelector(".panel-label").textContent = String(section.order);
  panel.querySelector(".panel-title").textContent = section.title;

  const body = panel.querySelector(".panel-body");
  let paragraphCount = 0;

  for (let i = 0; i < section.blocks.length; i += 1) {
    const block = section.blocks[i];
    const previous = i > 0 ? section.blocks[i - 1] : null;

    if (block.type === "p" || block.type === "text") {
      body.appendChild(renderParagraph(block, paragraphCount === 0));
      paragraphCount += 1;
      continue;
    }

    if (block.type === "callout") {
      body.appendChild(renderCallout(block));
      continue;
    }

    if (block.type === "highlight") {
      body.appendChild(renderHighlight(block));
      continue;
    }

    if (block.type === "subheading") {
      const heading = document.createElement("h3");
      heading.className = "subheading";
      heading.innerHTML = formatInlineMarkdown(block.text);
      body.appendChild(heading);
      continue;
    }

    if (block.type === "ul") {
      body.appendChild(renderList(block.items, false, previous && previous.type === "subheading"));
      continue;
    }

    if (block.type === "ol") {
      body.appendChild(renderList(block.items, true, previous && previous.type === "subheading"));
      continue;
    }

    if (block.type === "table") {
      body.appendChild(renderTable(block));
      continue;
    }

    if (block.type === "chart") {
      body.appendChild(renderChart(block));
      continue;
    }

    if (block.type === "qa") {
      body.appendChild(renderQA(block));
    }
  }

  root.appendChild(panel);
}

function assignStaggeredAnimation() {
  const revealItems = document.querySelectorAll(".reveal");
  revealItems.forEach((item, index) => {
    if (!item.style.getPropertyValue("--delay")) {
      item.style.setProperty("--delay", `${index * 70}ms`);
    }
  });
}

function normalizeThemeMode(rawValue) {
  const clean = String(rawValue || "").trim().toLowerCase();
  if (clean === "executive" || clean === "exec") {
    return "executive";
  }
  return "classic";
}

function updateThemeToggleState(requestedTheme, executiveApplied) {
  const button = document.getElementById("theme-toggle");
  if (!button) {
    return;
  }

  const wantsExecutive = requestedTheme === "executive";
  button.classList.toggle("is-executive", wantsExecutive);
  button.classList.toggle("is-fallback", false);

  button.textContent = wantsExecutive ? "Theme: Executive" : "Theme: Classic";
  button.title = wantsExecutive
    ? "Switch to classic theme"
    : "Switch to executive theme";
}

function wireActions() {
  const printButton = document.getElementById("print-cta");
  if (!printButton) {
    return;
  }

  printButton.addEventListener("click", () => {
    window.print();
  });

  const themeButton = document.getElementById("theme-toggle");
  if (themeButton) {
    themeButton.addEventListener("click", () => {
      const params = new URLSearchParams(window.location.search);
      const current = normalizeThemeMode(params.get("theme"));
      const next = current === "executive" ? "classic" : "executive";

      if (next === "classic") {
        params.delete("theme");
      } else {
        params.set("theme", "executive");
      }

      const query = params.toString();
      window.location.search = query ? `?${query}` : "";
    });
  }
}

function parseFilesParam(rawValue) {
  if (!rawValue) {
    return [];
  }

  return rawValue
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

function getNumericQueryParam(params, key) {
  const raw = params.get(key);
  if (raw === null || raw === "") {
    return null;
  }
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

async function fileExists(fileName) {
  try {
    const response = await fetch(fileName, { method: "HEAD" });
    return response.ok;
  } catch (_) {
    return false;
  }
}

function normalizeLegacyQuestionFileName(rawFile) {
  const value = (rawFile || "").trim();
  const qMatch = value.match(/^Q(\d+)(?:\.txt)?$/i);
  if (qMatch) {
    return `Q${qMatch[1].padStart(2, "0")}.txt`;
  }

  const swiggyMatch = value.match(/^Swiggy(\d+)(?:\.txt)?$/i);
  if (swiggyMatch) {
    return `Q${swiggyMatch[1].padStart(2, "0")}.txt`;
  }

  return value;
}

function normalizeQuestionKey(rawValue) {
  const cleaned = (rawValue || "").trim().replace(/^q=/i, "");
  const digitsOnly = cleaned.match(/^\d+$/);
  if (digitsOnly) {
    return `Q${digitsOnly[0].padStart(2, "0")}.txt`;
  }

  const normalized = normalizeLegacyQuestionFileName(cleaned);
  const bareQ = normalized.match(/^Q(\d{2})$/i);
  if (bareQ) {
    return `Q${bareQ[1]}.txt`;
  }

  return normalized;
}

async function loadJson(path) {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`Could not load ${path}`);
  }
  return response.json();
}

function companyRoot(companySlug) {
  return `data/companies/${companySlug}`;
}

function withCompanyQuestionPath(questionDir, fileName) {
  if (!fileName) {
    return "";
  }
  if (fileName.includes("/")) {
    return fileName;
  }
  return `${questionDir}/${fileName}`;
}

async function discoverCompanyQuestionFiles(questionDir) {
  const found = [];
  for (let i = 1; i <= 99; i += 1) {
    const fileName = `Q${String(i).padStart(2, "0")}.txt`;
    if (await fileExists(`${questionDir}/${fileName}`)) {
      found.push(fileName);
    }
  }
  return found;
}

async function resolveRequestedFiles(params) {
  const explicitFiles = parseFilesParam(params.get("files"));
  const requestedCompany = (params.get("company") || "").trim().toLowerCase();
  const bundleValue = (params.get("bundle") || "").trim().toLowerCase();
  const useSwiggyBundle = bundleValue === "swiggy";
  const useAllBundleWithoutCompany = !requestedCompany && bundleValue === "all";
  const company = requestedCompany || (useSwiggyBundle || useAllBundleWithoutCompany ? "swiggy" : "");
  const hasExplicitSingleSelection = Boolean(params.get("q")) || Boolean(params.get("file"));
  const shouldDefaultCompanyToAll =
    Boolean(requestedCompany) && !explicitFiles.length && !hasExplicitSingleSelection && !bundleValue;

  if (company) {
    const root = companyRoot(company);
    const companyConfig = await loadJson(`${root}/company.json`);
    const questionDir = companyConfig?.questions?.dir || `${root}/questions`;
    const configured = Array.isArray(companyConfig?.questions?.files)
      ? companyConfig.questions.files
      : [];
    const catalog = configured.length ? configured : await discoverCompanyQuestionFiles(questionDir);

    let chosen = [];

    if (explicitFiles.length) {
      chosen = explicitFiles.map((file) => withCompanyQuestionPath(questionDir, normalizeLegacyQuestionFileName(file)));
    } else if (bundleValue === "all" || useSwiggyBundle || shouldDefaultCompanyToAll) {
      chosen = catalog.map((file) => withCompanyQuestionPath(questionDir, file));
    } else if (params.get("q")) {
      chosen = [withCompanyQuestionPath(questionDir, normalizeQuestionKey(params.get("q")))];
    } else if (params.get("file")) {
      chosen = [withCompanyQuestionPath(questionDir, normalizeLegacyQuestionFileName(params.get("file")))];
    } else {
      chosen = [withCompanyQuestionPath(questionDir, catalog[0] || "Q01.txt")];
    }

    return {
      files: [...new Set(chosen.filter(Boolean))],
      company,
      companyConfig,
    };
  }

  if (explicitFiles.length) {
    const mapped = explicitFiles.map((file) => {
      const normalized = normalizeLegacyQuestionFileName(file);
      if (!normalized.includes("/") && /^Q\d{2}\.txt$/i.test(normalized)) {
        return withCompanyQuestionPath("data/companies/swiggy/questions", normalized);
      }
      return file;
    });
    return { files: [...new Set(mapped)], company: "", companyConfig: null };
  }

  const rawFile = (params.get("file") || "data/companies/swiggy/questions/Q01.txt").trim();
  const normalizedFile = normalizeLegacyQuestionFileName(rawFile);
  const singleFile =
    !normalizedFile.includes("/") && /^Q\d{2}\.txt$/i.test(normalizedFile)
      ? withCompanyQuestionPath("data/companies/swiggy/questions", normalizedFile)
      : rawFile;
  return { files: [singleFile], company: "", companyConfig: null };
}

async function fetchAndParseReport(fileName) {
  const response = await fetch(fileName);
  if (!response.ok) {
    throw new Error(`Could not load ${fileName}`);
  }

  const text = await response.text();
  const parsed = parseSections(text);

  if (!parsed.hasExplicitTitle) {
    const inferred = inferMetaFromFileName(fileName);
    parsed.questionNo = inferred.questionNo;
    parsed.questionText = inferred.questionText;
    parsed.brand = inferred.brand;
  }

  return parsed;
}

function renderQuestionIntro(root, parsed, questionIndex, breakBefore = true) {
  const intro = document.createElement("section");
  intro.className = `question-block reveal${breakBefore ? " print-break-before" : ""}`;
  intro.style.setProperty("--delay", `${120 + questionIndex * 60}ms`);

  const hero = document.createElement("div");
  hero.className = "question-hero question-hero-inline";
  hero.innerHTML = `
    <div class="question-number">${escapeHtml(parsed.questionNo)}</div>
    <div class="question-copy">
      <p class="question-label">Question</p>
      <h1>${formatInlineMarkdown(parsed.questionText)}</h1>
    </div>
  `;

  intro.appendChild(hero);
  root.appendChild(intro);
}

function getCollectionBrand(loaded) {
  const uniqueBrands = [...new Set(loaded.map((item) => item.parsed.brand.toUpperCase()))];
  if (uniqueBrands.length === 1) {
    return uniqueBrands[0];
  }
  return "STRATEGY";
}

function toDisplayBrand(brand) {
  return brand
    .toLowerCase()
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function computeCoverStats(loaded) {
  let totalSections = 0;
  let totalBlocks = 0;
  let tableCount = 0;
  let chartCount = 0;

  loaded.forEach((entry) => {
    totalSections += entry.parsed.sections.length;
    entry.parsed.sections.forEach((section) => {
      totalBlocks += section.blocks.length;
      section.blocks.forEach((block) => {
        if (block.type === "table") {
          tableCount += 1;
        } else if (block.type === "chart") {
          chartCount += 1;
        }
      });
    });
  });

  return { totalSections, totalBlocks, tableCount, chartCount };
}

function renderCoverPage(root, loaded, brand, coverConfig, authorName, themeMode = "classic") {
  const cover = document.createElement("section");
  cover.className = `front-page cover-page cover-${themeMode} consult-cover reveal`;
  cover.style.setProperty("--delay", "40ms");

  const stats = computeCoverStats(loaded);
  const monthYear = new Date().toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
  const displayBrand = toDisplayBrand(brand || "Swiggy");
  const brandUpper = displayBrand.toUpperCase();
  const kicker = "Product Casebook";
  const focusAreas = [
    "Growth",
    "Retention",
    "Monetisation",
    "Operations",
    "Marketplace",
    "Product Design",
  ];
  const descriptor =
    "A curated body of high-rigor case analysis spanning growth, retention, monetisation, marketplace expansion, and operational excellence — structured for senior PM interviews and leadership strategy reviews.";
  const focusHtml = focusAreas
    .map((label) => `<span class="consult-pill">${escapeHtml(label)}</span>`)
    .join("");

  cover.innerHTML = `
    <div class="consult-spine"></div>
    <div class="consult-frame">
      <header class="consult-header-band">
        <div class="consult-header-left">
          <span class="consult-dot"></span>
          <span class="consult-brand">${escapeHtml(brandUpper)}</span>
          <span class="consult-divider"></span>
          <span class="consult-header-meta">Strategy Portfolio</span>
          <span class="consult-header-meta">${escapeHtml(kicker)}</span>
        </div>
        <p class="consult-header-right">Confidential · ${escapeHtml(monthYear)}</p>
      </header>

      <main class="consult-main">
        <div class="consult-classification">
          <span class="consult-class-rule"></span>
          <span class="consult-class-text">Executive Strategy Dossier</span>
        </div>

        <p class="consult-eyebrow">Product Management · Case Analysis Series</p>

        <h1 class="consult-title-block">
          <span class="consult-title-line consult-title-light">
            ${escapeHtml(displayBrand)} <span class="consult-title-gold">Product</span>
          </span>
          <span class="consult-title-line consult-title-strong">Strategy Compendium</span>
        </h1>

        <div class="consult-divider-row">
          <span class="consult-divider-heavy"></span>
          <span class="consult-divider-thin"></span>
        </div>

        <p class="consult-descriptor">${escapeHtml(descriptor)}</p>

        <section class="consult-coverage">
          <p class="consult-coverage-label">Strategic Coverage</p>
          <div class="consult-pill-row">${focusHtml}</div>
        </section>

        <section class="consult-metrics-bar">
          <article class="consult-metric-item">
            <p class="consult-metric-number">${String(loaded.length).padStart(2, "0")}</p>
            <p class="consult-metric-label">Case Questions</p>
          </article>
          <article class="consult-metric-item">
            <p class="consult-metric-number">${stats.totalSections}</p>
            <p class="consult-metric-label">Structured Sections</p>
          </article>
          <article class="consult-metric-item">
            <p class="consult-metric-number">${stats.tableCount}</p>
            <p class="consult-metric-label">Data Tables</p>
          </article>
          <article class="consult-metric-item">
            <p class="consult-metric-number">${stats.chartCount}</p>
            <p class="consult-metric-label">Visual Charts</p>
          </article>
        </section>

        <div class="consult-watermark">S</div>
      </main>

      <footer class="consult-footer-band">
        <div class="consult-footer-left">
          <p class="consult-footer-kicker">Prepared By</p>
          <p class="consult-footer-value">${escapeHtml(authorName)}</p>
        </div>
        <div class="consult-footer-right">
          <p class="consult-footer-kicker">${escapeHtml(monthYear)}</p>
          <p class="consult-footer-value">${stats.totalBlocks} Structured Blocks</p>
        </div>
        <div class="consult-footer-accent"></div>
      </footer>
    </div>
  `;

  root.appendChild(cover);
}

function renderAuthorPage(root, authorProfile) {
  const authorName = authorProfile?.name || "Ashish Gayakwar";
  const authorImage = authorProfile?.image || "data/companies/swiggy/assets/author-photo.jpg";
  const authorRole = authorProfile?.role || "AI PRODUCT LEADER";
  const authorLinkedIn = authorProfile?.linkedin || "linkedin.com/in/ashishgayakwar";

  const author = document.createElement("section");
  author.className = "front-page author-page reveal print-break-before";
  author.style.setProperty("--delay", "80ms");

  author.innerHTML = `
    <div class="author-hero">
      <p class="author-hero-text">
        AI Product Leader working at the intersection of <strong>artificial intelligence</strong> and
        <strong>real-world product execution</strong> - building and scaling AI-powered products from zero to measurable impact.
      </p>
    </div>

    <div class="author-layout">
      <aside class="author-profile-card">
        <div class="author-photo-frame">
          <img
            class="author-photo"
            src="${escapeHtml(authorImage)}"
            alt="${escapeHtml(authorName)} portrait"
            onerror="this.style.display='none'; this.parentElement.classList.add('photo-missing');"
          />
          <div class="author-photo-fallback">AG</div>
        </div>
        <h2 class="author-name">${escapeHtml(authorName)}</h2>
        <p class="author-role">${escapeHtml(authorRole)}</p>
        <p class="author-link">
          <span class="linkedin-icon">in</span>
          <span>${escapeHtml(authorLinkedIn)}</span>
        </p>
      </aside>

      <div class="author-content">
        <article class="author-info-card">
          <h3 class="author-card-head">Core Expertise</h3>
          <div class="expertise-chips">
            <span class="expertise-chip">AI/ML Product Strategy</span>
            <span class="expertise-chip">Marketplace AI</span>
            <span class="expertise-chip">LLM Systems</span>
            <span class="expertise-chip">Human-in-the-Loop Design</span>
            <span class="expertise-chip">Cross-Functional Leadership</span>
            <span class="expertise-chip">0->1 Product Builds</span>
            <span class="expertise-chip">Trust & Safety AI</span>
            <span class="expertise-chip">Evaluation Frameworks</span>
          </div>
        </article>

        <article class="author-info-card">
          <h3 class="author-card-head">Background</h3>
          <p class="author-background">
            I build and scale AI-powered products end-to-end - from identifying high-leverage opportunities through
            production deployment and measurable business outcomes. I translate complex AI and system design concepts
            into clear, actionable product strategies that engineering and business teams can rally around.
          </p>
        </article>
      </div>
    </div>
  `;

  root.appendChild(author);
}

function renderErrorCard(root, message, delay = "160ms") {
  const errorCard = document.createElement("article");
  errorCard.className = "card warning reveal";
  errorCard.style.setProperty("--delay", delay);
  errorCard.innerHTML = `<p>${formatInlineMarkdown(message)}</p>`;
  root.appendChild(errorCard);
}

async function loadReport() {
  const params = new URLSearchParams(window.location.search);
  const strictBreaks = params.get("strictBreaks") === "1";
  const forcedFrontPages = params.get("frontPages") === "1";
  const requestedTheme = normalizeThemeMode(params.get("theme"));
  const requestedAuthorName = (params.get("author") || "").trim();
  const requestedAuthorImage = (params.get("authorImage") || "").trim();

  const titleNode = document.getElementById("question-title");
  const numberNode = document.getElementById("question-number");
  const brandNode = document.getElementById("brand-name");
  const deckNode = document.getElementById("deck-tag");
  const fileNode = document.getElementById("file-name");
  const root = document.getElementById("report-root");
  root.innerHTML = "";

  try {
    const resolved = await resolveRequestedFiles(params);
    const files = resolved.files;
    const companyConfig = resolved.companyConfig || null;
    const loaded = [];
    const failed = [];

    for (const file of files) {
      try {
        const parsed = await fetchAndParseReport(file);
        loaded.push({ file, parsed });
      } catch (error) {
        failed.push({ file, error: error.message });
      }
    }

    if (!loaded.length) {
      throw new Error("No report files could be loaded.");
    }

    const collectionMode = forcedFrontPages || loaded.length > 1;
    document.body.classList.toggle("collection-mode", collectionMode);
    const first = loaded[0];
    const executiveThemeActive = requestedTheme === "executive";
    document.body.classList.toggle("theme-executive", executiveThemeActive);
    document.body.classList.toggle("theme-classic", !executiveThemeActive);
    updateThemeToggleState(requestedTheme, executiveThemeActive);

    const chartConfig = companyConfig?.charts || {};
    const autoChartsQuery = params.get("autoCharts");
    const autoChartsEnabled =
      autoChartsQuery !== null ? autoChartsQuery !== "0" : chartConfig.autoFromTables !== false;
    const chartOptions = {
      minScore: getNumericQueryParam(params, "chartMinScore") ?? chartConfig.minScore,
      perQuestionCap: getNumericQueryParam(params, "chartPerQuestion") ?? chartConfig.perQuestionCap,
      perSectionCap: getNumericQueryParam(params, "chartPerSection") ?? chartConfig.perSectionCap,
      globalCap: getNumericQueryParam(params, "chartGlobalCap") ?? chartConfig.globalCap,
    };

    const autoChartStats = autoChartsEnabled
      ? applyAutoChartsAcrossDecks(loaded, chartOptions)
      : { candidates: 0, selected: 0 };

    if (strictBreaks) {
      loaded.forEach((entry) => {
        markPrintBreaks(entry.parsed.sections);
      });
    }

    const configBrand = companyConfig?.name ? String(companyConfig.name).toUpperCase() : "";
    const collectionBrand = configBrand || getCollectionBrand(loaded);
    const deckTag = companyConfig?.deckTag
      ? String(companyConfig.deckTag)
      : collectionMode
        ? "MULTI-QUESTION REPORT"
        : `${first.parsed.brand.toUpperCase()} STRATEGY`;
    const authorProfile = {
      name: requestedAuthorName || companyConfig?.author?.name || "Ashish Gayakwar",
      image:
        requestedAuthorImage ||
        companyConfig?.author?.image ||
        "data/companies/swiggy/assets/author-photo.jpg",
      role: companyConfig?.author?.role || "AI PRODUCT LEADER",
      linkedin: companyConfig?.author?.linkedin || "linkedin.com/in/ashishgayakwar",
    };
    const coverConfig = companyConfig?.cover || null;

    titleNode.textContent = collectionMode ? "Strategy Portfolio" : first.parsed.questionText;
    numberNode.textContent = collectionMode
      ? String(loaded.length).padStart(2, "0")
      : first.parsed.questionNo;
    brandNode.textContent = collectionMode ? collectionBrand : first.parsed.brand.toUpperCase();
    deckNode.textContent = deckTag;
    const sourceSummary =
      loaded.length === 1
        ? `Source: ${first.file}`
        : `Sources: ${loaded.length} files`;
    fileNode.textContent = autoChartStats.selected
      ? `${sourceSummary} • Charts: ${autoChartStats.selected}`
      : sourceSummary;

    let renderIndex = 0;
    if (collectionMode) {
      renderCoverPage(
        root,
        loaded,
        collectionBrand,
        coverConfig,
        authorProfile.name,
        executiveThemeActive ? "executive" : "classic"
      );

      for (let i = 0; i < loaded.length; i += 1) {
        const entry = loaded[i];
        renderQuestionIntro(root, entry.parsed, i, true);

        entry.parsed.sections.forEach((section) => {
          renderSection(root, section, renderIndex);
          renderIndex += 1;
        });
      }

      renderAuthorPage(root, authorProfile);
    } else {
      first.parsed.sections.forEach((section) => {
        renderSection(root, section, renderIndex);
        renderIndex += 1;
      });

      for (let i = 1; i < loaded.length; i += 1) {
        const entry = loaded[i];
        renderQuestionIntro(root, entry.parsed, i, true);

        entry.parsed.sections.forEach((section) => {
          renderSection(root, section, renderIndex);
          renderIndex += 1;
        });
      }
    }

    if (failed.length) {
      const missing = failed.map((item) => item.file).join(", ");
      renderErrorCard(root, `Skipped missing files: ${missing}`, "140ms");
    }

    assignStaggeredAnimation();
  } catch (error) {
    document.body.classList.remove("collection-mode");
    document.body.classList.remove("theme-executive");
    document.body.classList.add("theme-classic");
    updateThemeToggleState("classic", false);
    titleNode.textContent = "Report content not found";
    fileNode.textContent = "Source: unavailable";
    renderErrorCard(
      root,
      error.message +
        ". Use ?company=swiggy&bundle=all or ?company=swiggy&q=Q03 (legacy ?file still supported)",
      "160ms"
    );
  }
}

if (typeof document !== "undefined") {
  wireActions();
  loadReport();
}
