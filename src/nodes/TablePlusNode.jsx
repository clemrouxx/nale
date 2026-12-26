import { 
    TableNode,
  $createTableCellNode, 
  $createTableRowNode,
  $isTableCellNode,
  $isTableSelection
} from '@lexical/table';
import { $findMatchingParent } from '@lexical/utils';
import { $getSelection, $isRangeSelection } from 'lexical';

const LATEX_COLUMN_TYPES = { left: 'l', center: 'c', right: 'r' };

export class TablePlusNode extends TableNode {
  __columnAlignments;

  constructor(key) {
    super(key);
    this.__columnAlignments = {};
  }

  static getType() {
    return 'table-plus';
  }

  static clone(node) {
    const newNode = new TablePlusNode(node.__key);
    newNode.__columnAlignments = { ...node.__columnAlignments };
    return newNode;
  }

  getColumnAlignment(columnIndex) {
    const self = this.getLatest();
    return self.__columnAlignments[columnIndex] || 'left';
  }

  setColumnAlignment(columnIndex, alignment) {
    const self = this.getWritable();
    self.__columnAlignments[columnIndex] = alignment;
  }

  getLatexColumnType(columnIndex) {
    return LATEX_COLUMN_TYPES[this.getColumnAlignment(columnIndex)];
  }

  // Keep the alignments attached to their columns when columns are added or removed
  insertColumnAlignment(columnIndex) {
    this.__shiftColumnAlignments((i) => (i >= columnIndex ? i + 1 : i));
  }

  deleteColumnAlignments(firstIndex, lastIndex) {
    const count = lastIndex - firstIndex + 1;
    this.__shiftColumnAlignments((i) => (i < firstIndex ? i : (i > lastIndex ? i - count : null)));
  }

  __shiftColumnAlignments(newIndex) {
    const self = this.getWritable();
    self.__columnAlignments = Object.fromEntries(
      Object.entries(self.__columnAlignments)
        .map(([i, alignment]) => [newIndex(Number(i)), alignment])
        .filter(([i]) => i !== null)
    );
  }

  getColumnCount() {
    const self = this.getLatest();
    const firstRow = self.getFirstChild(); // Get first TableRowNode
    
    if (!firstRow) {
      return 0;
    }
    
    return firstRow.getChildrenSize(); // Number of cells in first row
  }

  exportJSON() {
    return {
      ...super.exportJSON(),
      columnAlignments: this.__columnAlignments,
      type: 'table-plus',
      version: 1,
    };
  }

  static importJSON(serializedNode) {
    const node = $createTablePlusNode();
    node.__columnAlignments = serializedNode.columnAlignments || {};
    return node;
  }

  toLatex(childrenStringList){
    return `  \\begin{tabular}{${Array.from({length: this.getColumnCount()}, (_, i) => this.getLatexColumnType(i)).join('')}}
    \\hline
    ${childrenStringList[0]}
    \\hline
    ${childrenStringList.slice(1).join("")}
    ${childrenStringList.length>1?"\\hline":""}
    \\end{tabular}
    `
  }
}

export function $createTablePlusNode(){
    return new TablePlusNode();
}

// The table and the range of columns covered by the current selection, or null outside of a table
export function $getSelectedColumns() {
  const selection = $getSelection();
  if (!$isRangeSelection(selection) && !$isTableSelection(selection)) return null;

  const cells = [selection.anchor, selection.focus].map((point) => $findMatchingParent(point.getNode(), $isTableCellNode));
  if (cells.some((cell) => !cell)) return null;

  const table = cells[0].getParent().getParent();
  if (!(table instanceof TablePlusNode)) return null;

  const indices = cells.map((cell) => cell.getIndexWithinParent());
  return { table, first: Math.min(...indices), last: Math.max(...indices) };
}

export function $createTablePlusNodeWithDimensions(rowCount,columnCount) {
  const tableNode = $createTablePlusNode();
  for (let iRow = 0; iRow < rowCount; iRow++) {
    const tableRowNode = $createTableRowNode();

    for (let iColumn = 0; iColumn < columnCount; iColumn++) {
      const tableCellNode = $createTableCellNode(false);
      tableRowNode.append(tableCellNode);
    }
    tableNode.append(tableRowNode);
  }
  return tableNode;
}