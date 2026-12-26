import {useLexicalComposerContext} from '@lexical/react/LexicalComposerContext';
import {$findMatchingParent, mergeRegister} from '@lexical/utils';
import {
  $getSelection,
  $insertNodes,
  $isRangeSelection,
  $nodesOfType,
  COMMAND_PRIORITY_EDITOR,
  COMMAND_PRIORITY_HIGH,
  createCommand,
  DELETE_CHARACTER_COMMAND,
  DELETE_LINE_COMMAND,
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