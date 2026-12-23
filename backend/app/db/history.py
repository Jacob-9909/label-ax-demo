"""Archive rows in label_history."""
import json

from app.core.encoding import encoded


def history_insert(kind, details, *, name=None, data=None, revision=None, when=None):
    def text_value(value):
        return f"convert_from(decode('{encoded(value.encode())}','base64'),'UTF8')"

    payload = text_value(json.dumps(details, ensure_ascii=False, allow_nan=False))
    filename = text_value(name) if name else 'NULL'
    blob = f"decode('{encoded(data)}','base64')" if data is not None else 'NULL'
    revision = 'NULL' if revision is None else int(revision)
    values = f"'{kind}',{revision},{payload}::jsonb,{filename},{blob}"
    query = "INSERT INTO label_history(kind,workspace_revision,details,name,data)"
    return f"{query} SELECT {values} WHERE {when}" if when else f"{query} VALUES ({values})"
