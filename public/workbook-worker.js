// The workbook stays inside a disposable worker. Only visible cells cross the boundary.
import {read,utils} from '/vendor/sheetjs.mjs';
let book;
function text(data){
  try{return new TextDecoder('utf-8',{fatal:true}).decode(data)}
  catch{return new TextDecoder('windows-1251').decode(data)}
}
function checkSize(bytes){
  const zip=new DataView(bytes);
  if(bytes.byteLength<22||zip.getUint32(0,true)!==0x04034b50)throw Error();
  let end=zip.byteLength-22;
  while(end>0&&zip.getUint32(end,true)!==0x06054b50)end--;
  if(!end)throw Error();
  let total=0,pos=zip.getUint32(end+16,true);
  for(let n=0;n<zip.getUint16(end+10,true);n++){
    if(zip.getUint32(pos,true)!==0x02014b50)throw Error();
    total+=zip.getUint32(pos+24,true);
    if(total>128*1024*1024)throw Error();
    pos+=46+zip.getUint16(pos+28,true)+zip.getUint16(pos+30,true)+zip.getUint16(pos+32,true);
  }
}
self.onmessage=({data})=>{
  try{
    const {ext,bytes,index,firstRow,firstCol,request}=data;
    if(bytes){
      if(ext==='xlsx'||ext==='ods')checkSize(bytes);
      const csv=ext==='csv'||ext==='tsv';
      book=read(csv?text(bytes):new Uint8Array(bytes),{
        type:csv?'string':'array',raw:csv,cellHTML:false,cellFormula:true,cellText:true,
        ...(ext==='tsv'?{FS:'\t'}:{})
      });
      if(!book.SheetNames.length)throw Error();
      postMessage({sheets:book.SheetNames});return;
    }
    const sheet=book.Sheets[book.SheetNames[index]];
    const end=utils.decode_range(sheet['!ref']||'A1:A1').e;
    const rowCount=end.r+1,colCount=end.c+1,rows=200,cols=40;
    if(rowCount>1048576||colCount>16384||!rowCount||!colCount)throw Error();
    const cells=[],labels=[];
    for(let c=firstCol;c<Math.min(colCount,firstCol+cols);c++)labels.push(utils.encode_col(c));
    for(let r=firstRow;r<Math.min(rowCount,firstRow+rows);r++){
      cells.push(labels.map(label=>{
        const cell=sheet[label+(r+1)];
        if(!cell)return null;
        const value=cell.w??(cell.v==null&&cell.f?'='+cell.f:utils.format_cell(cell));
        return {value,formula:cell.f,numeric:cell.t==='n'};
      }));
    }
    postMessage({rowCount,colCount,rows,cols,cells,labels,request});
  }catch{postMessage({error:true})}
};
