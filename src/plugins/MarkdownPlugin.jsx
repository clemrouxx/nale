import { MarkdownShortcutPlugin } from '@lexical/react/LexicalMarkdownShortcutPlugin';
import { HEADING, TRANSFORMERS } from '@lexical/markdown';
import { $isRootNode } from 'lexical';
import { $createNumberedHeadingNode, NumberedHeadingNode } from '../nodes/NumberedHeadingNode';
import { useDocumentOptions } from './Options/DocumentOptionsContext';
import { useDocumentStructureContext } from './NumberingPlugin/DocumentStructureContext';

export default function MarkdownPlugin() {
  const { documentOptions } = useDocumentOptions();
  const { nextLabelNumber, setNextLabelNumber } = useDocumentStructureContext();

  // "# ", "## " and "### " create numbered sections, only in document-level paragraphs
  const numberedHeading = {
    type: 'element',
    dependencies: [NumberedHeadingNode],
    export: () => null,
    regExp: /^(#{1,3})\s/,
    replace: (parentNode, children, match) => {
      if (parentNode.getType() !== 'paragraph' || !$isRootNode(parentNode.getParent())) return false;
      const heading = $createNumberedHeadingNode(match[1].length, documentOptions, nextLabelNumber);
      heading.append(...children);
      parentNode.replace(heading);
      heading.select(0, 0);
      setNextLabelNumber(nextLabelNumber + 1);
    },
  };

  return <MarkdownShortcutPlugin transformers={[numberedHeading, ...TRANSFORMERS.filter(t => t !== HEADING)]}/>;
}