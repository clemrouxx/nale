import { MathJax } from 'better-react-mathjax';
import { DecoratorNode } from 'lexical';
import { SelectableComponent } from '../plugins/SelectableComponent';
import MathEditor from '../plugins/MathPlugin/MathEditor';
import MathNodes from '../plugins/MathPlugin/MathNodes';
import { createRef } from 'react';
import { extractColorName, putInCommand } from '../plugins/LatexExportPlugin/latexUtils';
import { StylableNode } from './StylableNode';
import { DEFAULT_TEXT_STYLE } from '../utils/lexicalUtils';

export class MathNode extends StylableNode {
  constructor(inline,mathTree,versionCounter,is_numbered,labelNumber,style,key) {
    super(style,key);
    this.__inline = inline;
    this.__math_tree = mathTree;
    this.__version_counter = versionCounter;
    this.__is_numbered = is_numbered;
    this.__numbering = "?";
    this.__label_number = labelNumber ?? -1;
    this.__ref = createRef();
  }

  static clone(node) {
    return new MathNode(node.__inline,structuredClone(node.__math_tree),this.__version_counter,node.__is_numbered,node.__label_number,node.__style,node.__key);
  }

  // Getters
  static getType() {return 'math'}
  getMathTree(){return this.__math_tree}
  getNumbering() { return this.__numbering }
  isNumbered() { return this.__is_numbered }
  isInline(){return this.__inline}
  debugSetLabelNumber(labelNumber){ this.getWritable().__label_number=labelNumber } // Only for debugging in theory
  getLabel(){return `eq:${this.__label_number}`}
  getEditorRef(){ return this.__ref }

  // Setters
  setMathTree(mathTree){
    const writable = this.getWritable();
    writable.__math_tree = mathTree;
    writable.__version_counter++;
  }
  setNumbering(numbering){ this.getWritable().__numbering = structuredClone(numbering) }
  makeInline() { const writable = this.getWritable(); writable.__inline = true; writable.__is_numbered = false; writable.__version_counter++; }
  setIsNumbered(is_numbered) { const writable = this.getWritable().__is_numbered = is_numbered }

  updateNumbering(numbering){
    if (numbering !== this.__numbering) this.setNumbering(numbering);
  }
  
  // DOM

  createDOM(config) {
    const dom = document.createElement("span");
    dom.classList.add("editor-math");
    if (this.__is_numbered) dom.setAttribute("id",this.getLabel());
    return dom;
  }

  updateDOM(prevNode, dom) {
    return this.__version_counter !== prevNode.__version_counter; // Necessary to force some of the updates done to mathTree.
  }

  decorate(){
    return (
    <SelectableComponent inline={true} nodeKey={this.__key}>
      <MathEditor nodeKey={this.getKey()} ref={this.__ref} initMathTree={this.__math_tree} inline={this.__inline} numbering={this.__is_numbered?this.__numbering:null} color={this.__style.inlineStyle.color ?? ""}/>
    </SelectableComponent>
    );
  }

  // Import-export

  static importJSON(serializedNode) {
    const node = new MathNode(serializedNode.inline,serializedNode.math_tree,0,serializedNode.is_numbered,serializedNode.label_number,serializedNode.style);
    return node;
  }

  exportJSON() {
    return {
      ...super.exportJSON(),
      type:'math',
      inline:this.__inline,
      math_tree:this.__math_tree,
      is_numbered:this.__is_numbered,
      label_number:this.__label_number,
    };
  }

  toLatex(){
    let formula = MathNodes.getFormula(this.__math_tree,false);
    if (formula==="") formula = " ";// Solves compilation bug
    let s = "";
    if (this.__is_numbered){
      s += `\\begin{equation} \n ${formula} \n \\label{${this.getLabel()}} \n \\end{equation} \n`;
    }
    else{
      const delimiter = this.__inline ? "$" : "$$";
      s += `${delimiter}${formula}${delimiter}${this.__inline ? '' : '\n'}`
    }
    const color = extractColorName(this.getStyle().inlineStyle?.color);
    if (color){
      s = putInCommand(s,putInCommand(color,"\\textcolor"));
    }
    return s;
  }

}

export function $createMathNode(inline,label){
  return new MathNode(inline,structuredClone(MathNodes.DEFAULT_TREE),0,!inline,label,DEFAULT_TEXT_STYLE);
}