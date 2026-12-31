import { $createTextNode, $getSelection, $insertNodes, $isRangeSelection, $isTextNode, ElementNode } from 'lexical';
import { $findMatchingParent } from '@lexical/utils';

// An inline element : the footnote mark and its text are one single node, which sits where the mark is.
// The children (the footnote text) are only *displayed* under the containing block (see FootnotePlugin).
export class FootnoteNode extends ElementNode {
  static getType() { return 'footnote' }

  static clone(node) { return new FootnoteNode(node.__number, node.__key) }

  constructor(number = 0, key) {
    super(key);
    this.__number = number; // A number, or a symbol for title page footnotes
  }

  afterCloneFrom(prevNode) {
    super.afterCloneFrom(prevNode);
    this.__number = prevNode.__number;
  }

  getNumber() { return this.getLatest().__number }
  updateNumber(number) {
    if (number !== this.getNumber()) this.getWritable().__number = number;
  }

  // View

  createDOM() {
    const dom = document.createElement('span');
    dom.className = 'footnote';
    const mark = document.createElement('span'); // A real element, so that the caret can go on both sides
    mark.className = 'footnote-mark';
    mark.contentEditable = "false";
    const body = document.createElement('span');
    body.className = 'footnote-body';
    dom.append(mark, body);
    this.__setDOMNumber(dom);
    return dom;
  }

  updateDOM(prevNode, dom) {
    if (prevNode.__number !== this.__number) this.__setDOMNumber(dom);
    return false;
  }

  __setDOMNumber(dom) {
    const [mark, body] = dom.children;
    mark.textContent = body.dataset.number = this.__number || '?';
  }

  getDOMSlot(element) {
    return super.getDOMSlot(element).withElement(element.querySelector(':scope > .footnote-body')).withAfter(null);
  }

  // Serialization

  static importJSON(serializedNode) {
    const node = $createFootnoteNode();
    if (serializedNode.footnoteText === undefined) return node.updateFromJSON(serializedNode);
    // Older files stored the text as a plain string
    if (serializedNode.footnoteText) node.append($createTextNode(serializedNode.footnoteText));
    return node;
  }

  exportJSON() {
    return { ...super.exportJSON(), type: 'footnote', version: 2 };
  }

  // Behaviour

  isInline() { return true }
  canBeEmpty() { return true }
  // Both true (the default), else text typed at the start or end of the footnote is moved outside of it
  canInsertTextBefore() { return true }
  canInsertTextAfter() { return true }
  insertNewAfter() { return null }
}

export function $createFootnoteNode() {
  return new FootnoteNode();
}

export function $isFootnoteNode(node) {
  return node instanceof FootnoteNode;
}

// Text of a node, leaving out the footnotes (for table of contents, reference lists...)
export function $getTextWithoutFootnotes(node) {
  if ($isFootnoteNode(node)) return "";
  if (!node.getChildren) return node.getTextContent();
  return node.getChildren().map($getTextWithoutFootnotes).join("");
}

// selection.insertNodes works at block level and would put the nodes outside of a footnote
export function $insertInlineNodes(nodes) {
  const selection = $getSelection();
  if (!$isRangeSelection(selection)) return $insertNodes(nodes);
  if (!$findMatchingParent(selection.anchor.getNode(), $isFootnoteNode)) return selection.insertNodes(nodes);

  if (!selection.isCollapsed()) selection.removeText();
  const point = selection.anchor;
  const target = point.getNode();
  let parent = target;
  let index = point.offset;
  if ($isTextNode(target)) {
    parent = target.getParent();
    index = target.getIndexWithinParent();
    if (point.offset > 0) {
      index += 1;
      if (point.offset < target.getTextContentSize()) target.splitText(point.offset);
    }
  }
  parent.splice(index, 0, nodes);
  nodes.at(-1).selectNext(0, 0);
}
