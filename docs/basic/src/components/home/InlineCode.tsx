import styles from '../../pages/index.module.css';
import { withCodeKeys } from './codeKeys';

/** Render explicitly marked code terms without interpreting other Markdown. */
export default function InlineCode({ text }: { text: string; }) {
  const parts = withCodeKeys(text.split(/(`[^`]+`)/g), (part) => part);
  return (
    <>
      {parts.map(({ item: part, key }) =>
        part.startsWith('`') && part.endsWith('`')
          ? <code key={key} className={styles.inlineCode}>{part.slice(1, -1)}</code>
          : part
      )}
    </>
  );
}
