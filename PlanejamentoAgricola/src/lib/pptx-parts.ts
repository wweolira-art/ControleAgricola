const a="http://schemas.openxmlformats.org/drawingml/2006/main";
const p="http://schemas.openxmlformats.org/presentationml/2006/main";
const r="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const header='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const ns=' xmlns:a="'+a+'" xmlns:p="'+p+'" xmlns:r="'+r+'"';
const tree='<p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr></p:spTree>';
export function pptRelationships(items:Array<[string,string,string]>) {
  return header+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+
    items.map(([id,type,target])=>'<Relationship Id="'+id+'" Type="'+r+'/'+type+'" Target="'+target+'"/>').join("")+'</Relationships>';
}
export function pptMaster() {
  return header+'<p:sldMaster'+ns+'><p:cSld name="Agrícola">'+tree+'</p:cSld>'+
    '<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>'+
    '<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>';
}
export function pptLayout() {
  return header+'<p:sldLayout'+ns+' type="blank" preserve="1"><p:cSld name="Em branco">'+tree+'</p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>';
}
export function pptTheme() {
  const colors:Record<string,string>={dk1:"000000",lt1:"FFFFFF",dk2:"17385A",lt2:"E7EEF5",accent1:"2475A6",accent2:"4B8963",accent3:"E2A53B",accent4:"685A92",accent5:"38A2A1",accent6:"C96557",hlink:"0563C1",folHlink:"954F72"};
  const scheme=Object.entries(colors).map(([k,v])=>'<a:'+k+'><a:srgbClr val="'+v+'"/></a:'+k+'>').join("");
  const fill='<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>';
  const lines=[9525,25400,38100].map(w=>'<a:ln w="'+w+'">'+fill+'<a:prstDash val="solid"/></a:ln>').join("");
  const fonts='<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>';
  return header+'<a:theme xmlns:a="'+a+'" name="Agrícola"><a:themeElements><a:clrScheme name="Agrícola">'+scheme+
    '</a:clrScheme><a:fontScheme name="Arial"><a:majorFont>'+fonts+'</a:majorFont><a:minorFont>'+fonts+
    '</a:minorFont></a:fontScheme><a:fmtScheme name="Agrícola"><a:fillStyleLst>'+fill.repeat(3)+
    '</a:fillStyleLst><a:lnStyleLst>'+lines+'</a:lnStyleLst><a:effectStyleLst>'+
    '<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3)+'</a:effectStyleLst><a:bgFillStyleLst>'+fill.repeat(3)+
    '</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>';
}
