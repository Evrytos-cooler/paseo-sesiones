import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
function load(focus) {
  const output=ts.transpileModule(readFileSync(new URL('./name-dialog.tsx',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  const exports={},jsx=(type,props)=>({type,props});
  const deps={'react/jsx-runtime':{jsx,jsxs:jsx},react:{createContext:()=>({Provider:'Provider'}),useContext:()=>focus,useRef:value=>({current:value}),useCallback:fn=>fn,useEffect:()=>{}},'react-native':{View:'View'},'@getpaseo/plugin/client/react-native':{Modal:{Content:'Content'},TextInput:'SheetAwareTextInput'},'./dialog-initial-focus':{createDialogInitialFocus:()=>focus}};
  new Function('require','exports',output)(name=>deps[name]??assert.fail(name),exports);return exports;
}
test('name input preserves native IME/default-value props and cancels focus on user intent',()=>{
  const calls=[],focus={attach:(...a)=>calls.push(['attach',...a]),layout:(...a)=>calls.push(['layout',...a]),interaction:()=>calls.push(['interaction'])};
  const {NameDialogInput}=load(focus);let text='',ended=false;
  const input=NameDialogInput({defaultValue:'',editable:true,onChangeText:value=>text=value,onEndEditing:()=>ended=true});
  assert.equal(input.type,'SheetAwareTextInput');assert.equal(input.props.autoFocus,true);assert.equal(input.props.defaultValue,'');assert.equal(input.props.value,undefined);assert.equal(input.props.selection,undefined);
  input.props.ref({});assert.equal(calls[0][2],undefined);
  input.props.onLayout({nativeEvent:{layout:{width:300,height:44}}});assert.deepEqual(calls[1],['layout',300,44]);
  input.props.onChangeText('候选文字');assert.equal(text,'候选文字');assert.deepEqual(calls.at(-1),['interaction']);
  input.props.onEndEditing();assert(ended);
});
test('rename selection is initial-only and host blur is distinct from intentional focus movement',()=>{
  const calls=[],focus={attach:(...a)=>calls.push(['attach',...a]),layout:()=>{},interaction:()=>calls.push(['interaction'])};
  const {NameDialogInput}=load(focus);let submitted=false;
  const input=NameDialogInput({value:'Name',selectTextOnFocus:true,onSubmitEditing:()=>submitted=true});
  input.props.ref({});assert.equal(calls[0][2],4);assert.equal(input.props.selectTextOnFocus,true);
  input.props.onBlur({nativeEvent:{relatedTarget:null}});assert.equal(calls.length,1);
  input.props.onBlur({nativeEvent:{relatedTarget:{}}});assert.deepEqual(calls.at(-1),['interaction']);
  input.props.onSubmitEditing({nativeEvent:{}});assert(submitted);
  input.props.onKeyPress({nativeEvent:{key:'Tab'}});assert.deepEqual(calls.at(-1),['interaction']);
});
