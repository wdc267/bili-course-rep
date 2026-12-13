const docxLib = globalThis.docx || {};
const { Document, Packer, Paragraph, TextRun, HeadingLevel } = docxLib;

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return h ? (h + ':' + String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0')) : (String(m).padStart(2, '0') + ':' + String(ss).padStart(2, '0'));
}

function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function downloadText(name, text, mime = 'text/plain;charset=utf-8') {
  downloadBlob(name, new Blob([text], { type: mime }));
}

function safeName(name) {
  return String(name || '课程笔记').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 80) || '课程笔记';
}

function plain(s) {
  return String(s || '').replace(/\*\*(.*?)\*\*/g, '$1').replace(/\*(.*?)\*/g, '$1').replace(/\x60([^\x60]*)\x60/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
}

function parseMarkdown(md) {
  const lines = String(md || '').split(/\r?\n/);
  const out = [];
  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    let m = line.match(/^(#{1,4})\s+(.+)$/);
    if (m) { out.push({ type: 'h' + m[1].length, text: plain(m[2]) }); continue; }
    m = line.match(/^\s*[-*]\s+(.+)$/);
    if (m) { out.push({ type: 'bullet', text: plain(m[1]) }); continue; }
    m = line.match(/^\s*\d+\.\s+(.+)$/);
    if (m) { out.push({ type: 'numbered', text: plain(m[1]) }); continue; }
    out.push({ type: 'p', text: plain(line) });
  }
  return out;
}

function toDocxNodes(md, title) {
  const nodes = [];
  if (title) nodes.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: title, bold: true })] }));
  for (const n of parseMarkdown(md)) {
    if (n.type === 'h1') nodes.push(new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: n.text, bold: true })] }));
    else if (n.type === 'h2') nodes.push(new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: n.text, bold: true })] }));
    else if (n.type === 'h3' || n.type === 'h4') nodes.push(new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun({ text: n.text, bold: true })] }));
    else if (n.type === 'bullet') nodes.push(new Paragraph({ bullet: { level: 0 }, children: [new TextRun(n.text)] }));
    else if (n.type === 'numbered') nodes.push(new Paragraph({ numbering: { reference: 'notes', level: 0 }, children: [new TextRun(n.text)] }));
    else nodes.push(new Paragraph({ children: [new TextRun(n.text)] }));
  }
  return nodes;
}

function markdownToPlain(md) {
  let s = String(md || '').replace(/\r/g, '');
  s = s.replace(/^\s*```[^\n]*$/gm, '');
  s = s.replace(/^#{1,6}\s+/gm, '');
  s = s.replace(/\*\*(.*?)\*\*/g, '$1').replace(/\*(.*?)\*/g, '$1');
  s = s.replace(/\x60([^\x60]*)\x60/g, '$1');
  s = s.replace(/^\s*[-*+]\s+/gm, '• ');
  s = s.replace(/^\s*\d+\.\s+/gm, (m) => m.trim() + ' ');
  s = s.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  s = s.replace(/^>\s?/gm, '');
  s = s.replace(/\n{3,}/g, '\n\n');
  return s.trim();
}

async function plainNoteDocx(title, plain) {
  const lines = String(plain || '').split(/\r?\n/);
  if (lines.length && lines[0].trim() === String(title || '').trim()) lines.shift();
  const children = [new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: title, bold: true })] })];
  for (const line of lines) {
    if (!line.trim()) continue;
    children.push(new Paragraph({ children: [new TextRun(line)] }));
  }
  const doc = new Document({ sections: [{ children }] });
  return await Packer.toBlob(doc);
}

async function noteDocx(title, md) {
  const doc = new Document({
    numbering: { config: [{ reference: 'notes', levels: [{ level: 0, format: 'decimal', text: '%1.', alignment: 'left' }] }] },
    sections: [{ children: toDocxNodes(md, title) }],
  });
  return await Packer.toBlob(doc);
}

function transcriptMarkdown(video, transcript) {
  const cues = Array.isArray(transcript.cues) ? transcript.cues : [];
  const lines = [];
  lines.push('# 原文：' + (video.videoTitle || video.title || ''));
  lines.push('');
  lines.push('- B站：' + (video.bvid || ''));
  lines.push('- 来源：' + (transcript.source || '字幕'));
  if (video.duration) lines.push('- 时长：' + fmtTime(video.duration));
  lines.push('');
  if (cues.length) {
    for (const c of cues) lines.push('[' + fmtTime(c.from) + '] ' + c.text);
  } else {
    lines.push(String(transcript.text || '').trim());
  }
  lines.push('');
  return lines.join('\n');
}

async function transcriptDocx(video, transcript) {
  const title = '原文：' + (video.videoTitle || video.title || '');
  const cues = Array.isArray(transcript.cues) ? transcript.cues : [];
  const children = [new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: title, bold: true })] })];
  children.push(new Paragraph({ children: [new TextRun('B站：' + (video.bvid || '') + '　来源：' + (transcript.source || '字幕'))] }));
  if (cues.length) {
    for (const c of cues) children.push(new Paragraph({ children: [new TextRun({ text: '[' + fmtTime(c.from) + '] ', bold: true }), new TextRun(c.text)] }));
  } else {
    for (const p of String(transcript.text || '').split(/\n+/)) if (p.trim()) children.push(new Paragraph({ children: [new TextRun(p)] }));
  }
  const doc = new Document({ sections: [{ children }] });
  return await Packer.toBlob(doc);
}

export { downloadBlob, downloadText, safeName, fmtTime, noteDocx, plainNoteDocx, markdownToPlain, transcriptMarkdown, transcriptDocx };
