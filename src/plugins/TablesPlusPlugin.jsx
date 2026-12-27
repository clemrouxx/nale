import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {$findMatchingParent, mergeRegister} from '@lexical/utils';
import {
  $getSelection,
  $insertNodes,
  $isLineBreakNode,
  $isRangeSelection,
  $nodesOfType,
  COMMAND_PRIORITY_CRITICAL,
  COMMAND_PRIORITY_EDITOR,
  COMMAND_PRIORITY_HIGH,
  createCommand,
  DELETE_CHARACTER_COMMAND,
  DELETE_LINE_COMMAND,
  KEY_ARROW_DOWN_COMMAND,
  KEY_ARROW_UP_COMMAND,
  KEY_ENTER_COMMAND,
  KEY_TAB_COMMAND
} from 'lexical';
import {useEffect} from 'react';

import { $createTableFloatNode } from '../nodes/TableFloatNode';
import { TablePlusNode } from '../nodes/TablePlusNode';
import { useDocumentStructureContext } from './NumberingPlugin/DocumentStructureContext';
import { useDocumentOptions } from './Options/DocumentOptionsContext';
import { $isTableCellNode, $isTableNode } from '@lexical/table';

export const INSERT_TABLE_FLOAT_COMMAND = createCommand('INSERT_TABLE_FLOAT_COMMAND');

// Whether the caret is on the first (up) or last (down) visual line of the cell
function isCaretOnEdgeLine(cellElement, isUp) {
  const domSelection = window.getSelection();
  if (!domSelection.rangeCount) return false;
  const range = domSelection.getRangeAt(0);
  let caret = range.getClientRects()[0];
  if (!caret) { // Empty lines have no range rectangle, so we measure the node at the caret instead
    const container = range.startContainer;
    const node = container.childNodes?.[range.startOffset] ?? container;
    caret = (node.getBoundingClientRect ? node : node.parentElement).getBoundingClientRect();
  }
  const edge = (isUp ? cellElement.firstElementChild : cellElement.lastElementChild)?.getBoundingClientRect();
  if (!edge) return true;
  return isUp ? caret.top < edge.top + caret.height/2 : caret.bottom > edge.bottom - caret.height/2;
}

// Up/Down go to the same column of the previous/next row, and leave the table from the first/last row
function $moveVertically(editor, event, isUp) {
  const selection = $getSelection();
  if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
  if (!$isRangeSelection(selection) || !selection.isCollapsed()) return false;

  const cell = $findMatchingParent(selection.anchor.getNode(), $isTableCellNode);
  if (!cell) return false;

  // Inside a multiline cell, let the browser move between the lines
  if (!isCaretOnEdgeLine(editor.getElementByKey(cell.getKey()), isUp)) return true;

  const row = cell.getParent();
  const table = row.getParent();
  const targetRow = isUp ? row.getPreviousSibling() : row.getNextSibling();
  const target = targetRow?.getChildAtIndex(cell.getIndexWithinParent());

  if (target) {
    if (isUp) target.selectEnd(); // End of the last line
    else { // End of the first line
      const paragraph = target.getFirstChild();
      const lineBreak = paragraph.getChildren().find($isLineBreakNode);
      if (lineBreak) lineBreak.selectPrevious();
      else paragraph.selectEnd();
    }
  }
  else { // Out of the table : to the text before, or to the caption after
    const outside = isUp ? table.getPreviousSibling() ?? table.getParent().getPreviousSibling() : table.getNextSibling();
    if (!outside) return false;
    outside.selectEnd();
  }
  event.preventDefault();
  return true;
}

export default function TablesPlusPlugin() {
  const [editor] = useLexicalComposerContext();
  const {nextLabelNumber,setNextLabelNumber} = useDocumentStructureContext();
  const {documentOptions} = useDocumentOptions();

  // Column alignments are stored on the table, so they have to be passed on to the cells' DOM
  useEffect(() => {
    return editor.registerUpdateListener(({editorState}) => {
      editorState.read(() => {
        $nodesOfType(TablePlusNode).forEach((table) => {
          table.getChildren().forEach((row) => {
            row.getChildren().forEach((cell, column) => {
              editor.getElementByKey(cell.getKey())?.setAttribute("data-align", table.getColumnAlignment(column));
            });
          });
        });
      });
    });
  }, [editor]);

  useEffect(() => {
    return mergeRegister(
      editor.registerCommand(
        INSERT_TABLE_FLOAT_COMMAND, // Essentially same as for INSERT_FIGURE_COMMAND
        () => {
            const tableFloatNode = $createTableFloatNode(nextLabelNumber,documentOptions);
            setNextLabelNumber(nextLabelNumber+1);
            $insertNodes([tableFloatNode]);
            return true;
        },
        COMMAND_PRIORITY_EDITOR,
      ),
      editor.registerCommand(DELETE_CHARACTER_COMMAND,
        () => {
          const selection = $getSelection();
          
          if (!$isRangeSelection(selection)) {
            return false;
          }

          const nodes = selection.getNodes();
          const fullTableNode = nodes.find(node => $isTableNode(node));
          if (fullTableNode){// Then delete the whole floating element
            fullTableNode.getParent().remove();
            return true;
          }
          const tableCellNode = nodes.find(node => 
            $isTableCellNode(node) || $isTableCellNode(node.getParent())
          );

          if (tableCellNode) { // At least one is a cell
            // Instead of deleting the cell, just clear its content

            for (let i = 0; i < nodes.length; i++) {
              const node = nodes[i];
              const cell = $isTableCellNode(node) 
              ? node 
              : node.getParent();
              if ($isTableCellNode(cell)) cell.clear();
            }
            
            return true;
          }

          return false; // Let default behavior handle non-table cases
        },
        COMMAND_PRIORITY_HIGH
      ),

      // Critical priority : has to run before the arrow handling of Lexical's TablePlugin
      editor.registerCommand(KEY_ARROW_UP_COMMAND, (event) => $moveVertically(editor, event, true), COMMAND_PRIORITY_CRITICAL),
      editor.registerCommand(KEY_ARROW_DOWN_COMMAND, (event) => $moveVertically(editor, event, false), COMMAND_PRIORITY_CRITICAL),

      // Enter in a table cell moves to the cell below (Shift+Enter still breaks the line)
      editor.registerCommand(KEY_ENTER_COMMAND,
        (event) => {
          const selection = $getSelection();
          if (event?.shiftKey || !$isRangeSelection(selection)) return false;

          const cell = $findMatchingParent(selection.anchor.getNode(), $isTableCellNode);
          if (!cell) return false;

          event?.preventDefault();
          const nextRow = cell.getParent().getNextSibling(); // null on the last row
          nextRow?.getChildAtIndex(cell.getIndexWithinParent())?.selectEnd();
          return true;
        },
        COMMAND_PRIORITY_HIGH
      ),

      // Tab moves to the next cell, Shift+Tab to the previous one (wrapping between rows)
      editor.registerCommand(KEY_TAB_COMMAND,
        (event) => {
          const selection = $getSelection();
          if (!$isRangeSelection(selection)) return false;

          const cell = $findMatchingParent(selection.anchor.getNode(), $isTableCellNode);
          if (!cell) return false;

          event.preventDefault(); // Keep the focus in the editor, even in the first or last cell
          const row = cell.getParent();
          const target = event.shiftKey
            ? cell.getPreviousSibling() ?? row.getPreviousSibling()?.getLastChild()
            : cell.getNextSibling() ?? row.getNextSibling()?.getFirstChild();
          target?.selectEnd();
          return true;
        },
        COMMAND_PRIORITY_HIGH
      ),

      editor.registerCommand(DELETE_LINE_COMMAND,
        () => {
          // Same logic as above
          const selection = $getSelection();
          
          if (!$isRangeSelection(selection)) {
            return false;
          }

          const nodes = selection.getNodes();
          const tableCellNode = nodes.find(node => 
            $isTableCellNode(node) || $isTableCellNode(node.getParent())
          );

          if (tableCellNode) {
            const cell = $isTableCellNode(tableCellNode) 
              ? tableCellNode 
              : tableCellNode.getParent();
            
            if ($isTableCellNode(cell)) {
              cell.clear();
              return true;
            }
          }

          return false;
        },
        COMMAND_PRIORITY_HIGH
      )
    )
  }, [editor,nextLabelNumber,documentOptions]);

  return null;
}