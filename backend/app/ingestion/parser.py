import re, os
from app.schemas.models import Chunk
def _words(text): return re.findall(r'\S+',text)
def _chunk(text,page=None,slide=None,size=200,overlap=30):
    words=_words(re.sub(r'\s+',' ',text).strip()); out=[]; start=0
    while start<len(words):
        end=min(start+size,len(words)); out.append(Chunk(text=' '.join(words[start:end]),index=len(out),page=page,slide=slide))
        if end==len(words): break
        start=end-overlap
    return out
def parse_and_chunk(path:str,mime:str)->list[Chunk]:
    ext=os.path.splitext(path)[1].lower(); items=[]
    if ext=='.pdf' or mime=='application/pdf':
        from pypdf import PdfReader
        items=[(p.extract_text() or '',i+1,None) for i,p in enumerate(PdfReader(path).pages)]
    elif ext=='.docx':
        from docx import Document
        document=Document(path)
        text_parts=[p.text for p in document.paragraphs]
        text_parts.extend(cell.text for table in document.tables for row in table.rows for cell in row.cells)
        items=[('\n'.join(text_parts),None,None)]
    elif ext=='.pptx':
        from pptx import Presentation
        items=[('\n'.join(sh.text for sh in slide.shapes if hasattr(sh,'text')),None,i+1) for i,slide in enumerate(Presentation(path).slides)]
    elif ext in {'.txt','.md'}:
        with open(path,encoding='utf-8-sig') as f: items=[(f.read(),None,None)]
    else: raise ValueError('Unsupported file format.')
    result=[]
    for text,page,slide in items: result.extend(_chunk(text,page,slide))
    if not result:
        raise ValueError('No extractable text was found in this document.')
    return [c.model_copy(update={'index':i}) for i,c in enumerate(result)]
