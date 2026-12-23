import { Fragment, type ReactNode } from 'react';
import { isSafeHttpUrl } from '../lib/validation';

interface MessageContentProps {
  text: string;
}

const URL_OR_CODE_REGEX = /(`[^`\n]+`|https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;

function renderInline(segment: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  const regex = new RegExp(URL_OR_CODE_REGEX.source, 'g');

  while ((match = regex.exec(segment)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <Fragment key={`${keyPrefix}-t-${lastIndex}`}>
          {segment.slice(lastIndex, match.index)}
        </Fragment>
      );
    }

    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${match.index}`}
          className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono text-[13px] text-slate-800 dark:text-slate-200"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (isSafeHttpUrl(token)) {
      nodes.push(
        <a
          key={`${keyPrefix}-u-${match.index}`}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-600 dark:text-blue-400 underline decoration-blue-600/30 dark:decoration-blue-400/30 hover:decoration-blue-600 dark:hover:decoration-blue-400 break-all"
        >
          {token}
        </a>
      );
    } else {
      nodes.push(<Fragment key={`${keyPrefix}-r-${match.index}`}>{token}</Fragment>);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < segment.length) {
    nodes.push(
      <Fragment key={`${keyPrefix}-e-${lastIndex}`}>{segment.slice(lastIndex)}</Fragment>
    );
  }

  return nodes;
}

export function MessageContent({ text }: MessageContentProps) {
  const parts = text.split(/(```[\s\S]*?```)/g);

  return (
    <div className="text-[15px] leading-relaxed text-slate-800 dark:text-slate-200 break-words whitespace-pre-wrap">
      {parts.map((part, idx) => {
        if (part.startsWith('```') && part.endsWith('```') && part.length >= 6) {
          const inner = part.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, '').replace(/^\n/, '');
          return (
            <pre
              key={`block-${idx}`}
              className="my-2 p-3 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto font-mono text-[13px] leading-snug text-slate-800 dark:text-slate-200"
            >
              <code>{inner}</code>
            </pre>
          );
        }
        return <Fragment key={`inline-${idx}`}>{renderInline(part, `p-${idx}`)}</Fragment>;
      })}
    </div>
  );
}
