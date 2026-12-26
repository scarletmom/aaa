import Link from 'next/link';
import type { ReactNode } from 'react';

const INLINE = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*/g;
const linkClass = 'font-semibold text-fg underline decoration-2 decoration-marker underline-offset-4';

/** `[words](link)` and `**bold**`. Only links on this site and http(s) ones become links. */
function inline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, words, href, bold] = match;
    parts.push(text.slice(end, match.index));
    end = match.index + whole.length;
    if (bold) parts.push(<strong key={end} className="font-semibold text-fg">{bold}</strong>);
    else if (/^\/(?!\/)/.test(href)) parts.push(<Link key={end} href={href} className={linkClass}>{words}</Link>);
    else if (/^https?:\/\//i.test(href)) parts.push(<a key={end} href={href} rel="noopener noreferrer" target="_blank" className={linkClass}>{words}</a>);
    else parts.push(words);
  }
  return [...parts, text.slice(end)];
}

function Block({ text }: { text: string }) {
  if (text.startsWith('## ')) return <h2 className="title mt-10 text-[24px] text-fg first:mt-0">{inline(text.slice(3))}</h2>;
  if (text.startsWith('> ')) return <blockquote className="title border-l-4 border-marker pl-5 text-[22px] leading-snug text-fg">{inline(text.replace(/^> ?/gm, ''))}</blockquote>;
  if (/^[-*] /.test(text)) {
    return <ul className="list-disc space-y-1.5 pl-6 marker:text-muted">{text.split('\n').map((line, index) => <li key={index}>{inline(line.replace(/^[-*] /, ''))}</li>)}</ul>;
  }
  return <p>{inline(text)}</p>;
}

/** A post's text as it's written in the admin: paragraphs, `## ` headings, `> ` quotes and `- ` lists. */
export default function PostBody({ body }: { body: string }) {
  const blocks = body.replace(/\r\n?/g, '\n').split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
  return <div className="space-y-5 text-[17.5px] leading-[1.7] text-fg-2">{blocks.map((block, index) => <Block key={index} text={block} />)}</div>;
}
