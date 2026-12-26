/** Reject file-type spoofing before the upload. This is a format signature check, not image decoding. */
export async function matchesVisitImage(file:File):Promise<boolean>{
  const b=new Uint8Array(await file.slice(0,64).arrayBuffer());
  const bytes=(expected:number[])=>expected.every((v,i)=>b[i]===v);
  const str=(start:number,end:number)=>String.fromCharCode(...b.slice(start,end));
  if(file.type==="image/jpeg")return bytes([0xff,0xd8,0xff])&&b.length>=4;
  if(file.type==="image/png")return bytes([137,80,78,71,13,10,26,10])&&b.length>=24&&str(12,16)==="IHDR";
  if(file.type==="image/webp")return b.length>=16&&str(0,4)==="RIFF"&&str(8,12)==="WEBP"&&["VP8 ","VP8L","VP8X"].includes(str(12,16));
  if(file.type==="image/heic"||file.type==="image/heif"){
    if(b.length<16||str(4,8)!=="ftyp")return false;
    const brands=new Set(["heic","heix","hevc","hevx","heim","heis","mif1","msf1"]);
    if(brands.has(str(8,12)))return true;
    for(let i=16;i+3<b.length;i+=4)if(brands.has(str(i,i+4)))return true;
  }
  return false;
}
