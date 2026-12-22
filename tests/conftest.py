import os
import sqlite3
import tempfile
import json
from pathlib import Path
import pytest

sandbox = tempfile.TemporaryDirectory()
root = Path(sandbox.name)
os.environ["PAPERSTUDIO_DATA"] = str(root)
vault = root / "literature_vault"
vault.mkdir()
for number in range(32):
    (vault / f"Article{number}.md").write_text(
        f"---\ntitle: Article {number}\ntopic: Topic {number % 4}\ntags: [methods]\n---\n\n"
        f"## 精读笔记\n\nSample observations for article {number} [[Article1]]",encoding="utf-8")
with sqlite3.connect(root/"zotero.sqlite") as database:
    database.executescript("""
    create table collections(collectionID,collectionName,parentCollectionID);
    create table collectionItems(collectionID,itemID);
    create table itemData(itemID,fieldID,valueID);
    create table fields(fieldID,fieldName);
    create table itemDataValues(valueID,value);
    create table itemCreators(itemID,creatorID,orderIndex);
    create table creators(creatorID,firstName,lastName);
    create table itemAttachments(itemID,parentItemID,path,contentType);
    create table deletedItems(itemID);
    create table items(itemID,key,itemTypeID,dateModified);
    create table itemTypes(itemTypeID,typeName);
    insert into items values (1,'sample',1,1);
    insert into itemTypes values (1,'journalArticle');
    insert into fields values (1,'title');
    insert into itemData values (1,1,1);
    insert into itemDataValues values (1,'Sample journal article');
    """)
database.close()
(root/"settings.json").write_text(json.dumps({"vault_dir":str(vault),"zotero_dir":str(root)}))


@pytest.fixture(autouse=True)
def isolated_storage():
    from backend.config import DATA_DIR
    assert DATA_DIR == root
