import re


def format_citation(paper, style):
    from citeproc import CitationStylesStyle, CitationStylesBibliography, Citation, CitationItem, formatter
    from citeproc.source.json import CiteProcJSON
    import citeproc_styles
    from pathlib import Path
    kind = paper.get("kind")
    authors = [name.strip() for name in re.split(r";|；|\sand\s", paper.get("authors") or "") if name.strip()]
    year = re.search(r"\b(?:1|2)\d{3}\b",paper.get("date") or "")
    types = {"journalArticle":("article-journal","article"),"conferencePaper":("paper-conference","inproceedings"),
             "thesis":("thesis","phdthesis"),"preprint":("manuscript","misc"),"book":("book","book")}
    entry_type, bib_type = types.get(kind, ("document","misc"))
    if style == "bibtex":
        fields = {"title":paper["title"],"author":" and ".join(authors),"year":year.group() if year else "",
                  {"article":"journal","inproceedings":"booktitle","phdthesis":"school"}.get(bib_type,"publisher"):paper.get("venue"),
                  "number":paper.get("issue"), **{key:paper.get(key) for key in ["doi","url","volume","pages"]}}
        key = re.sub(r"\W","",paper.get("id","paper"))[-28:]
        def escape(value):
            return re.sub(r"([&%$#_{}])",r"\\\1",value)
        return "@"+bib_type+"{"+key+",\n"+",\n".join(f"  {field} = {{{escape(value)}}}" for field,value in fields.items() if value)+"\n}"
    styles = {"gbt7714":"china-national-standard-gb-t-7714-2015-numeric","apa":"apa","ieee":"ieee"}
    record = {"id":"entry","type":entry_type,"title":paper["title"],"author":[]}
    for name in authors:
        parts = name.split(",",1) if "," in name else name.rsplit(" ",1)[::-1]
        record["author"].append({"family":parts[0],"given":parts[1].strip()} if len(parts)==2 else {"literal":name})
    if year:
        record["issued"] = {"date-parts":[[int(year.group())]]}
    for field, dest in {"doi":"DOI","venue":"publisher" if kind in ("thesis","book") else "container-title","url":"URL","volume":"volume","issue":"issue","pages":"page"}.items():
        if paper.get(field):
            record[dest] = paper[field]
    path = Path(citeproc_styles.__file__).parent / "styles" / (styles[style]+".csl")
    bibliography = CitationStylesBibliography(CitationStylesStyle(str(path),validate=False),CiteProcJSON([record]),formatter.plain)
    bibliography.register(Citation([CitationItem("entry")]))
    return str(bibliography.bibliography()[0])
