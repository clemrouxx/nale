import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { $findMatchingParent, mergeRegister } from '@lexical/utils';
import {
  $createTextNode,
  $getNearestNodeFromDOMNode,
  $getSelection,
  $isElementNode,
  $isNodeSelection,
  $isRangeSelection,
  $isTextNode,
  $nodesOfType,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_EDITOR,
  createCommand,
  DELETE_CHARACTER_COMMAND,
  KEY_ENTER_COMMAND,
  PASTE_COMMAND,
  TextNode,
} from 'lexical';
import { useEffect } from 'react';

import { $createFootnoteNode, $isFootnoteNode, FootnoteNode } from '../nodes/FootnoteNode';
import { MathNode } from '../nodes/MathNode';
import MathTree from './MathPlugin/MathTree';
import { showToast } from '../ui/Toast';
import { parseBibTeX } from '../utils/bibliographyUtils';
import { INSERT_FIGURE_COMMAND } from './ImagesPlugin';
import { INSERT_TABLE_FLOAT_COMMAND } from './TablesPlusPlugin';

export const INSERT_FOOTNOTE_COMMAND = createCommand('INSERT_FOOTNOTE_COMMAND');

const ZERO_WIDTH_SPACE = "\u200B";
const NO_FOOTNOTE_TYPES = ["footnote","affiliation","code","latex"];

export const $findFootnote = (node) => $findMatchingParent(node, $isFootnoteNode);

function $isAtEdge(point, footnote, isStart) {
  let node = point.getNode();
  if (isStart ? point.offset !== 0 : point.offset !== ($isElementNode(node) ? node.getChildrenSize() : node.getTextContentSize())) return false;
  while (!node.is(footnote)) {
    if (isStart ? node.getPreviousSibling() : node.getNextSibling()) return false;
    node = node.getParent();
  }
  return true;
}

// Caret right after the mark. With no text there, the browser moves it back inside the footnote, and an
// empty text node is not enough : we use a zero-width space, removed as soon as something is typed.
function $selectAfter(footnote) {
  let next = footnote.getNextSibling();
  if (!$isTextNode(next)) {
    next = $createTextNode(ZERO_WIDTH_SPACE);
    footnote.insertAfter(next);
    next.select(1, 1);
  }
  else next.select(0, 0);
}

// Backspace & Delete never remove a footnote with some content by accident
function $onDeleteCharacter(isBackward) {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;
  const point = selection.anchor;
  const node = point.getNode();
  const footnote = $findFootnote(node);

  if (footnote) {
    if (footnote.isEmpty()) {
      footnote.selectPrevious();
      footnote.remove();
      return true;
    }
    if (!$isAtEdge(point, footnote, isBackward)) return false;
    if (isBackward) footnote.selectPrevious();
    else $selectAfter(footnote);
    return true;
  }

  // Outside of a footnote, next to one : go inside
  let neighbour = null;
  if (point.type === "element") neighbour = node.getChildAtIndex(point.offset - (isBackward ? 1 : 0));
  else if (point.offset === (isBackward ? 0 : node.getTextContentSize())) neighbour = isBackward ? node.getPreviousSibling() : node.getNextSibling();
  if (!$isFootnoteNode(neighbour)) return false;

  if (neighbour.isEmpty()) neighbour.remove();
  else if (isBackward) neighbour.selectEnd();
  else neighbour.selectStart();
  return true;
}

// Enter leaves the footnote (Shift+Enter breaks the line)
function $onEnter(event) {
  const selection = $getSelection();
  if ($isNodeSelection(selection)) { // Math node at the end of which we are
    const node = selection.getNodes()[0];
    if (node instanceof MathNode && $findFootnote(node) && MathTree.isCursorAtEnd(node.getMathTree())) {
      event?.preventDefault();
      node.selectNext(0, 0);
      return true;
    }
    return false;
  }
  if (!$isRangeSelection(selection) || event?.shiftKey) return false;
  const footnote = $findFootnote(selection.anchor.getNode());
  if (!footnote) return false;
  event?.preventDefault();
  $selectAfter(footnote);
  return true;
}

// Pasting in a footnote : the text is pasted as a single line
function $onPaste(event) {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) || !$findFootnote(selection.anchor.getNode())) return false;
  const text = event.clipboardData?.getData('text/plain');
  if (!text || parseBibTeX(text).length > 0) return false; // Files and .bib entries are handled elsewhere
  event.preventDefault();
  selection.insertText(text.replace(/\s*[\r\n]+\s*/g, " ").replace(/\t/g, " "));
  return true;
}

function $removeZeroWidthSpace(textNode) {
  const text = textNode.getTextContent();
  if (text.length < 2 || !text.includes(ZERO_WIDTH_SPACE)) return;
  const index = text.indexOf(ZERO_WIDTH_SPACE);
  const selection = $getSelection();
  if ($isRangeSelection(selection)) { // Keep the caret at the same place
    [selection.anchor, selection.focus].forEach((point) => {
      if (point.key === textNode.getKey() && point.offset > index) point.set(point.key, point.offset - 1, "text");
    });
  }
  textNode.setTextContent(text.slice(0, index) + text.slice(index + 1));
}

// Only inline content can live in a footnote
function $keepInline(footnote) {
  footnote.getChildren().forEach((child) => {
    if (child instanceof MathNode && !child.isInline()) child.makeInline();
    else if ($isFootnoteNode(child) || ($isElementNode(child) && !child.isInline())) {
      child.getChildren().forEach((grandChild) => child.insertBefore(grandChild));
      child.remove();
    }
    else if (!child.isInline?.() && child.getType() !== "text" && child.getType() !== "linebreak") child.remove();
  });
}

// Lexical only adds the <br> that makes an empty element editable to block elements. Ours needs it too.
function setEmptyLineBreaks(editor, editorState) {
  editorState.read(() => {
    $nodesOfType(FootnoteNode).forEach((node) => {
      const dom = editor.getElementByKey(node.getKey());
      if (dom) node.getDOMSlot(dom).setManagedLineBreak(node.isEmpty() ? "empty" : null);
    });
  });
}

const $getDOMBody = (editor, key) => editor.getElementByKey(key).querySelector(':scope > .footnote-body');

// Lexical puts the caret of an "element" selection on the outer element of a node, even when its
// children live in a slot (see getDOMSlot). We move it into the footnote text.
function fixCaret(editor, editorState) {
  const points = editorState.read(() => {
    const selection = $getSelection();
    if (!$isRangeSelection(selection)) return null;
    return [selection.anchor, selection.focus].map((point) => ({
      key: point.key, offset: point.offset,
      inFootnote: point.type === "element" && $isFootnoteNode(point.getNode()),
    }));
  });
  const domSelection = window.getSelection();
  if (!points?.some((p) => p.inFootnote) || !domSelection.anchorNode) return;

  const [anchor, focus] = points.map((point, i) => {
    if (point.inFootnote) return [$getDOMBody(editor, point.key), point.offset];
    return i === 0 ? [domSelection.anchorNode, domSelection.anchorOffset] : [domSelection.focusNode, domSelection.focusOffset];
  });
  if (domSelection.anchorNode !== anchor[0] || domSelection.focusNode !== focus[0]) {
    domSelection.setBaseAndExtent(...anchor, ...focus);
  }
}

// Moves the footnote texts under their block, and makes room for them
function createLayout(editor) {
  let hosts = new Map(); // block element -> padding we added to it
  let observer = null;

  const findHost = (element, root) => {
    while (element.parentElement !== root && !element.parentElement.classList.contains("editor-abstract")) element = element.parentElement;
    return element;
  };

  const layout = () => {
    const root = editor.getRootElement();
    if (!root) return;
    const bodiesByHost = new Map();
    root.querySelectorAll(".footnote-body").forEach((body) => {
      const host = findHost(body, root);
      if (!bodiesByHost.has(host)) bodiesByHost.set(host, []);
      bodiesByHost.get(host).push(body);
    });

    hosts.forEach((_, host) => {
      if (!bodiesByHost.has(host)) {
        host.classList.remove("footnote-host");
        host.style.paddingBottom = "";
      }
    });

    const newHosts = new Map();
    bodiesByHost.forEach((bodies, host) => {
      host.classList.add("footnote-host");
      const added = host.style.paddingBottom ? (hosts.get(host) ?? 0) : 0;
      let top = host.offsetHeight - added;
      let total = 0;
      bodies.forEach((body, index) => {
        body.toggleAttribute("data-first", index === 0);
        body.toggleAttribute("data-last", index === bodies.length - 1);
        body.style.top = `${top + total}px`;
        total += body.offsetHeight;
        observer?.observe(body);
      });
      host.style.paddingBottom = "";
      const basePadding = parseFloat(getComputedStyle(host).paddingBottom) || 0;
      host.style.paddingBottom = `${basePadding + total}px`;
      newHosts.set(host, total);
      observer?.observe(host);
    });
    hosts = newHosts;
  };

  return {
    layout,
    start() {
      observer = new ResizeObserver(() => requestAnimationFrame(layout));
      const root = editor.getRootElement();
      if (root) observer.observe(root);
      layout();
    },
    stop() { observer?.disconnect() },
  };
}

export default function FootnotePlugin() {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    const { layout, start, stop } = createLayout(editor);
    start();

    const onClick = (event) => {
      const root = editor.getRootElement();
      // On the mark : go to the text
      if (event.target.classList.contains("footnote-mark")) {
        editor.update(() => {
          const node = $getNearestNodeFromDOMNode(event.target);
          if ($isFootnoteNode(node)) node.selectEnd();
        });
        return;
      }
      if (event.target.closest(".footnote-body")) return;
      // Right after a mark at the end of a line, the browser would put the caret before the mark
      const mark = [...root.querySelectorAll(".footnote-mark")].find((element) => {
        const box = element.getBoundingClientRect();
        const distance = event.clientX - box.right;
        const range = document.caretRangeFromPoint?.(event.clientX, event.clientY);
        return distance >= 0 && event.clientY >= box.top && event.clientY <= box.bottom
          && (distance < box.width || !range || box.right >= range.getBoundingClientRect().right);
      });
      if (mark) editor.update(() => {
        const node = $getNearestNodeFromDOMNode(mark);
        if ($isFootnoteNode(node) && !node.getNextSibling()) $selectAfter(node);
      });
    };

    const $blockInFootnote = () => {
      const selection = $getSelection();
      if (!$isRangeSelection(selection) || !$findFootnote(selection.anchor.getNode())) return false;
      showToast("Cannot insert this inside a footnote.",2000,"warning");
      return true;
    };

    return mergeRegister(
      stop,
      editor.registerUpdateListener(({ editorState }) => {
        setEmptyLineBreaks(editor, editorState);
        layout();
        fixCaret(editor, editorState);
      }),
      editor.registerRootListener((root, previousRoot) => {
        previousRoot?.removeEventListener("click", onClick);
        root?.addEventListener("click", onClick);
      }),
      editor.registerNodeTransform(FootnoteNode, $keepInline),
      editor.registerNodeTransform(TextNode, $removeZeroWidthSpace),
      editor.registerCommand(INSERT_FOOTNOTE_COMMAND, () => {
        const selection = $getSelection();
        if (!$isRangeSelection(selection)) return false;
        const end = selection.isBackward() ? selection.anchor : selection.focus;
        if ($findMatchingParent(end.getNode(), (n) => NO_FOOTNOTE_TYPES.includes(n.getType()))) {
          showToast("Cannot add a footnote here.",2000,"warning");
          return true;
        }
        selection.anchor.set(end.key, end.offset, end.type); // The mark goes after the selected text
        selection.focus.set(end.key, end.offset, end.type);
        const footnote = $createFootnoteNode();
        selection.insertNodes([footnote]);
        footnote.select();
        return true;
      }, COMMAND_PRIORITY_EDITOR),
      editor.registerCommand(DELETE_CHARACTER_COMMAND, $onDeleteCharacter, COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(KEY_ENTER_COMMAND, $onEnter, COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(PASTE_COMMAND, $onPaste, COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(INSERT_FIGURE_COMMAND, $blockInFootnote, COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(INSERT_TABLE_FLOAT_COMMAND, $blockInFootnote, COMMAND_PRIORITY_CRITICAL),
    );
  }, [editor]);

  return null;
}
