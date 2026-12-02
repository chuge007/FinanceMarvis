/**
 * AI 回答结构解析：只认标题、列表和 [EV:id] 引用。
 *
 * 模型可能不遵守格式；解析失败不抛错，而是把整段当“未结构化”，
 * 并明确告诉用户不能把无引用内容当作已验证证据。
 */
export interface AiSection {
  title: string;
  body: string;
}

export interface ParsedAiResponse {
  sections: AiSection[];
  citations: string[];
  invalidCitations: string[];
  structured: boolean;
  hasEvidenceSection: boolean;
  hasGapSection: boolean;
}

const EVIDENCE_PATTERN = /\[EV:([\w.:\-^]+)\]/g;

export function parseAiResponse(text: string, allowedIds: string[] = []): ParsedAiResponse {
  const sections: AiSection[] = [];
  const lines = text.split('\n');
  let current: AiSection | null = null;
  for (const line of lines) {
    if (line.startsWith('## ')) {
      if (current) sections.push(current);
      current = { title: line.slice(3).trim(), body: '' };
    } else if (current) {
      current.body += `${line}\n`;
    } else if (line.trim()) {
      current = { title: '未命名', body: `${line}\n` };
    }
  }
  if (current) sections.push(current);
  for (const section of sections) section.body = section.body.trim();

  const allowed = new Set(allowedIds);
  const citations = new Set<string>();
  const invalid = new Set<string>();
  for (const match of text.matchAll(EVIDENCE_PATTERN)) {
    const id = match[1];
    if (allowed.has(id)) citations.add(id);
    else invalid.add(id);
  }

  const titles = sections.map((s) => s.title);
  return {
    sections,
    citations: [...citations],
    invalidCitations: [...invalid],
    structured: lines.some((line) => line.startsWith('## ')),
    hasEvidenceSection: titles.some((t) => /证据|依据/.test(t)),
    hasGapSection: titles.some((t) => /缺|未验证|数据缺口/.test(t)),
  };
}
