import CodeBlock from '@theme/CodeBlock';
import { useMemo } from 'react';
import { CodeHintsContext, getCodeHints } from './CodeHints';

export default function FocusCode({ id, variant = 'usage', language = 'tsx', children }: {
  id: string;
  variant?: string;
  language?: string;
  children: string;
}) {
  const hints = useMemo(() => getCodeHints(id, variant), [id, variant]);
  return (
    <CodeHintsContext.Provider value={hints}>
      <CodeBlock language={language}>{children}</CodeBlock>
    </CodeHintsContext.Provider>
  );
}
