"""Read FTA processing steps and log templates without importing the target project."""

import ast
import re
from collections import defaultdict
from pathlib import Path


FUNCTION = (ast.FunctionDef, ast.AsyncFunctionDef)
LEVELS = {"debug", "info", "warning", "error", "critical", "exception"}
SENSITIVE = re.compile(r"password|passwd|secret|credential|decrypt|reveal|_blob|cert_pw|(?:^|_)pw(?:_|$)", re.I)
PRIVATE_LITERAL = re.compile(r"(?:[a-z]:[\\/]|\\\\|/(?:Users|home)/|[\w.+-]+@[\w.-]+\.[a-z]{2,}|[a-zA-Z0-9+/=]{48,})", re.I)
GUARDS = {
    "not bl": "BL이 없는 경우 (Case2)",
    "bl": "BL이 있는 경우",
    "archive_root is None": "보관 폴더를 결정할 수 없는 경우",
    "not _case_ready_for_archive(case)": "신고 건이 보관 조건을 충족하지 않는 경우",
    "action == 'deduplicate'": "보관 위치에 동일한 파일이 있는 경우",
    "not source.is_file()": "이동할 원본 파일이 없는 경우",
}


def expression(node):
    text = ast.unparse(node)
    return "조건식 (코드 참조)" if PRIVATE_LITERAL.search(text) else text


def guard(test, positive=True):
    text = expression(test)
    if text in ("bl", "not bl") and not positive:
        return GUARDS["not bl" if text == "bl" else "bl"]
    if positive and text in GUARDS:
        return GUARDS[text]
    return ("조건 충족 " if positive else "조건 불충족 ") + text


def ends_block(statements):
    return bool(statements) and isinstance(statements[-1], (ast.Return, ast.Raise, ast.Continue, ast.Break))


def events(node, conditions=()):
    """Yield calls after their arguments, with enclosing branch and early-exit guards."""
    if isinstance(node, list):
        for stmt in node:
            yield from events(stmt, conditions)
            if isinstance(stmt, ast.If) and ends_block(stmt.body) and not ends_block(stmt.orelse):
                conditions += (guard(stmt.test, False),)
        return
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
        return
    if isinstance(node, ast.If):
        yield from events(node.test, conditions)
        yield from events(node.body, conditions + (guard(node.test),))
        yield from events(node.orelse, conditions + (guard(node.test, False),))
        return
    if isinstance(node, (ast.For, ast.AsyncFor, ast.While)):
        test = node.test if isinstance(node, ast.While) else node.iter
        yield from events(test, conditions)
        label = "반복 조건 " + expression(test) if isinstance(node, ast.While) else expression(test) + " 항목마다"
        yield from events(node.body, conditions + (label,))
        yield from events(node.orelse, conditions + ("반복이 정상 종료된 경우",))
        return
    if isinstance(node, ast.Try):
        yield from events(node.body, conditions)
        for handler in node.handlers:
            label = expression(handler.type) if handler.type else "예외"
            yield from events(handler.body, conditions + (label + " 발생 시",))
        yield from events(node.orelse, conditions + ("예외 없이 처리된 경우",))
        yield from events(node.finalbody, conditions + ("종료 시",))
        return
    if isinstance(node, ast.IfExp):
        yield from events(node.test, conditions)
        yield from events(node.body, conditions + (guard(node.test),))
        yield from events(node.orelse, conditions + (guard(node.test, False),))
        return
    for child in ast.iter_child_nodes(node):
        yield from events(child, conditions)
    if isinstance(node, ast.Call):
        yield node, conditions


def dotted(node):
    if isinstance(node, ast.Name):
        return node.id
    if isinstance(node, ast.Attribute):
        base = dotted(node.value)
        return base + "." + node.attr if base else ""
    return ""


class Module:
    def __init__(self, root, file):
        self.path = file.relative_to(root).as_posix()
        self.lines = file.read_text(encoding="utf-8-sig").splitlines()
        tree = ast.parse("\n".join(self.lines), filename=self.path)
        self.functions = {fn.name: fn for fn in tree.body if isinstance(fn, FUNCTION)}
        self.roles = {}
        self.aliases = {}
        self.calls = {}
        for line in self.lines:
            if line.lstrip().startswith("#") and "|" in line:
                cells = [s.strip() for s in line.split("|")]
                if len(cells) >= 6 and cells[1] in self.functions and cells[-1]:
                    self.roles[cells[1]] = cells[-1]
        for stmt in tree.body:
            if isinstance(stmt, ast.ImportFrom) and stmt.module and not stmt.level:
                for alias in stmt.names:
                    self.aliases[alias.asname or alias.name] = stmt.module + "." + alias.name
            elif isinstance(stmt, ast.Import):
                for alias in stmt.names:
                    key = alias.asname or alias.name.split(".")[0]
                    self.aliases[key] = alias.name if alias.asname else key

    def callees(self, name):
        if name not in self.calls:
            self.calls[name] = list(events(self.functions[name].body))
        return self.calls[name]


def log_kind(level, text, runner):
    if runner:
        return "runner"
    if level in ("ERROR", "CRITICAL", "EXCEPTION"):
        return "failure"
    if level == "WARNING":
        return "warning"
    if "정리 완료" in text or ("성공" in text and ("제외" in text or "실패" in text)):
        return "summary"
    if "완료" in text or "통과" in text or "확인됨" in text:
        return "success"
    return "progress"


def template(node):
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        return node.value
    if isinstance(node, ast.JoinedStr):
        return ast.unparse(node)
    return None


def code_excerpt(module, node, symbol):
    start = node.lineno
    if isinstance(node, FUNCTION) and node.body:
        first = node.body[0]
        if ast.get_docstring(node) and len(node.body)>1:
            first = node.body[1]
        start = first.lineno
    lines = module.lines[start-1:node.end_lineno]
    if SENSITIVE.search(symbol) or any(PRIVATE_LITERAL.search(line) or SENSITIVE.search(line) for line in lines):
        return "# 해당 구현은 원본 파일의 표시된 줄에서 확인하세요."
    excerpt = "\n".join(lines[:12])
    clipped = len(lines)>12 or len(excerpt)>720
    return excerpt[:720].rstrip() + ("\n…" if clipped else "")


# Values below are illustrative shapes. Only keys reached by the inspected function are selected.
EXAMPLE_VALUES = {
    "worklist": '[{"key": "2026-2902", "invoice_path": "2026-2902.xlsx", …}]',
    "cases": '{"2026-2902": {…}}', "paths": '{"invoice": Path("02_인보이스"), …}',
    "input_archive": '{"moved": […], "failed": [{"key": "2026-2902", "detail": "파일 사용 중"}], …}',
    "driver": "<Edge WebDriver>", "current_item": '{"key": "2026-2902", …}',
    "key": '"2026-2902"', "co_path": '"2026-2902.pdf"', "invoice_path": '"2026-2902.xlsx"',
    "bl_path": "None", "cfg": "{…}", "mail_sent": "True", "timing_mail_sent": "True",
    "refresh_profile": "False", "국가": '"중국"', "origin_path": '"원산지증명기초자료.xlsx"',
    "master": 'Path("원산지증명기초자료.xlsx")', "has_bl": "True", "stopped_at": "None",
    "codemap": '[{"key": "2026-2902", "rows": [{"code": "WB160000200900", …}, …]}]',
    "code": '"WB160000200900"', "codes": '["WB160000200900", …]', "total": "610268.8",
    "items": '[{"code": "WB160000200900", "fob": 9625.06, "weight": 700, …}, …]',
    "weights": '{"WB160000200900": 700, …}', "written_rows": '["WB160000200900", …]',
    "removed_rows": '["PS047000100900", …]', "loaded_rows": "7",
    "exporter": '"GMB KOREA CORP."', "importer": '"QINGDAO GMB AUTOMOTIVE CO LTD"',
    "invoice_no": '"2026-2902"', "invoice_date": '"2026-11-26"', "seqno": '"53123-26-******X"',
    "action": '"move"', "source": 'Path("01_면장/2026-2902.pdf")',
    "destination": 'Path("TEMP/면장/2026-2902.pdf")', "temp_dir": 'Path("03_임시파일")',
    "archive_root": 'Path("03_임시파일/TEMP")', "category": '"면장"', "unipass_items": "{…}",
    "unipass_common": "{…}", "unipass_overview": "{…}", "warnings": "[]", "excluded": "[]",
}


def safe_key(node):
    if isinstance(node, ast.Constant) and isinstance(node.value, str):
        if re.fullmatch(r"[\w. -]{1,48}", node.value) and not SENSITIVE.search(node.value):
            return node.value
    return None


def mapping_example(keys):
    fields = {}
    for path in keys:
        key, _, subkey = path.partition(".")
        fields.setdefault(key, [])
        if subkey:
            fields[key].append(subkey)
    pairs = []
    for key, subkeys in list(fields.items())[:4]:
        value = mapping_example(subkeys) if subkeys else EXAMPLE_VALUES.get(key, "…")
        pairs.append(f'"{key}": {value}')
    if len(fields) > 4:
        pairs.append("…")
    return "{" + ", ".join(pairs) + "}"


def function_contract(module, name, target, cache, active=()):
    identity = (module.path, name)
    if identity in cache:
        return cache[identity]
    fn = module.functions[name]
    args = [*fn.args.posonlyargs, *fn.args.args]
    defaults = {arg.arg: val for arg, val in zip(reversed(args), reversed(fn.args.defaults))}
    defaults.update({arg.arg: val for arg,val in zip(fn.args.kwonlyargs,fn.args.kw_defaults) if val is not None})
    args += [*([fn.args.vararg] if fn.args.vararg else []), *fn.args.kwonlyargs,
             *([fn.args.kwarg] if fn.args.kwarg else [])]
    reads = {arg.arg: [] for arg in args}
    writes = []
    aliases = {arg.arg: arg.arg for arg in args}
    returns = []
    assignments = {}
    def visit(node):
        if isinstance(node, (*FUNCTION, ast.ClassDef, ast.Lambda)):
            return
        yield node
        for part in ast.iter_child_nodes(node):
            yield from visit(part)
    body = [node for stmt in fn.body for node in visit(stmt)]
    for node in body:
        if isinstance(node, (ast.Assign, ast.AnnAssign)) and node.value:
            value = node.value
            for dst in node.targets if isinstance(node, ast.Assign) else [node.target]:
                if isinstance(dst, ast.Name):
                    assignments[dst.id] = value
                    if isinstance(value, ast.Call) and dotted(value.func) == "dict" and value.args:
                        value = value.args[0]
                    if isinstance(value, ast.BoolOp) and isinstance(value.op, ast.Or):
                        value = value.values[0]
                    if dotted(value) in aliases:
                        aliases[dst.id] = aliases[dotted(value)]
        if isinstance(node, ast.Return):
            returns.append(node.value)
        key = None
        if isinstance(node, ast.Subscript):
            obj, key = node.value, safe_key(node.slice)
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr in ("get","setdefault") and node.args:
            obj, key = node.func.value, safe_key(node.args[0])
        if key and dotted(obj) in aliases:
            arg = aliases[dotted(obj)]
            if isinstance(node, ast.Subscript) and isinstance(node.ctx, ast.Store):
                if arg in ("ctx","context"):
                    writes.append(key)
            else:
                reads[arg].append(key)

    # Follow forwarding wrappers and ctx helpers; keep other parameters scoped to their own function.
    def nested(call):
        found = target(module, dotted(call.func))
        if not found or len(active) >= 5 or (found[0].path,found[1]) in (*active,identity):
            return None
        return function_contract(*found,target,cache,(*active,identity))
    ctxarg = next((key for key in reads if key in ("ctx","context")), None)
    delegated = {}
    state_aliases = {}
    if ctxarg:
        for call, _ in module.callees(name):
            passed_ctx = any(aliases.get(dotted(a)) == ctxarg or dotted(a).endswith(".context") for a in call.args)
            if not passed_ctx and not any(v is call for v in returns):
                continue
            child = nested(call)
            if child:
                if passed_ctx:
                    reads[ctxarg].extend(child[1])
                    child_writes = child[2]
                    if len(child_writes) == 1:
                        state_key = child_writes[0]
                        for variable, assignment in assignments.items():
                            if assignment is call and child[3] == state_key:
                                state_aliases[variable] = state_key
                                writes.append(state_key)
                        if call.keywords and child[4]:
                            writes.extend(f"{state_key}.{kw.arg}" for kw in call.keywords if kw.arg and not SENSITIVE.search(kw.arg))
                    if any(v is call for v in returns) or child[0]["returns"].startswith("None"):
                        writes.extend(child_writes)
                delegated[id(call)] = child[0]["returns"]
    updated_kwargs = False
    for node in body:
        if isinstance(node, ast.Subscript) and isinstance(node.ctx, ast.Store) and dotted(node.value) in state_aliases:
            key = safe_key(node.slice)
            if key:
                writes.append(f"{state_aliases[dotted(node.value)]}.{key}")
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == "update" and node.args:
            values = node.args[0]
            if fn.args.kwarg and dotted(values) == fn.args.kwarg.arg:
                updated_kwargs = True
            state_key = state_aliases.get(dotted(node.func.value))
            if state_key and isinstance(values, ast.Dict):
                writes.extend(f"{state_key}.{key}" for key in map(safe_key, values.keys) if key)

    def return_value(value, depth=0):
        if depth > 3:
            return "…"
        if value is None or isinstance(value,ast.Constant) and value.value is None:
            return "None (반환값 없음)"
        if isinstance(value, ast.Call):
            if id(value) in delegated:
                return delegated[id(value)]
            child = nested(value)
            if child:
                return child[0]["returns"]
        if isinstance(value, ast.Name) and ctxarg and aliases.get(value.id) == ctxarg:
            return "ctx · " + (mapping_example(writes) if writes else "전달받은 실행 상태")
        if isinstance(value, ast.Name):
            if depth and value.id in EXAMPLE_VALUES:
                return EXAMPLE_VALUES[value.id]
            value = assignments.get(value.id,value)
        if isinstance(value, ast.Dict):
            return mapping_example(k for k in map(safe_key,value.keys) if k)
        if isinstance(value, ast.Constant):
            if isinstance(value.value,(bool,int,float)):
                return repr(value.value)
            if safe_key(value):
                return repr(value.value)
        if isinstance(value, (ast.List,ast.ListComp)):
            return "[…]"
        if isinstance(value, ast.Tuple):
            return "(" + ", ".join(return_value(v, depth+1) for v in value.elts) + ")"
        if depth:
            return dotted(value) or "…"
        annotation = ast.unparse(fn.returns) if fn.returns else ""
        if annotation and not PRIVATE_LITERAL.search(annotation):
            return annotation
        return "실행 시 결정 · " + (dotted(value.func)+"() 결과" if isinstance(value,ast.Call) and dotted(value.func) else dotted(value) or "계산 결과")

    parameters=[]
    type_examples={"bool":"True","str":'"문자열"', "int":"1", "float":"1.0", "Path":'Path("자료")'}
    for arg in args:
        key = arg.arg
        annotation = ast.unparse(arg.annotation) if arg.annotation else ""
        if SENSITIVE.search(key):
            example = "보호된 값"
        elif reads[key]:
            example = mapping_example(reads[key])
        elif key == "source" and "str" in annotation:
            example = annotation
        else:
            example = EXAMPLE_VALUES.get(key) or type_examples.get(annotation) or annotation
            if not example:
                example = ("{}" if key in ("ctx","context","cfg","case","item") or arg is fn.args.kwarg else
                           "()" if arg is fn.args.vararg else "호출 시 전달되는 "+key)
        default = defaults.get(key)
        if isinstance(default,ast.Constant) and (default.value is None or isinstance(default.value,(bool,int,float))):
            example += " · 기본값 "+repr(default.value)
        parameters.append({"name":key,"value":example})
    alternatives = list(dict.fromkeys(return_value(v) for v in returns))
    result = {"parameters":parameters,"returns":" 또는 ".join(alternatives[:5]) if alternatives else "None (반환값 없음)"}
    # Identify helpers returning the same nested mapping they stored in ctx.
    returned_names = {v.id for v in returns if isinstance(v, ast.Name)}
    state_key = None
    for node in body:
        if isinstance(node, ast.Assign) and dotted(node.value) in returned_names:
            for dst in node.targets:
                if isinstance(dst, ast.Subscript) and ctxarg and aliases.get(dotted(dst.value)) == ctxarg:
                    state_key = safe_key(dst.slice)
    metadata=(result,list(dict.fromkeys(reads.get(ctxarg,[]))),list(dict.fromkeys(writes)),state_key,updated_kwargs)
    if not active:
        cache[identity]=metadata
    return metadata


def inspect_units(root, bindings):
    root = Path(root)
    modules = {}
    for directory in ("task", "core"):
        for file in sorted((root / directory).rglob("*.py")):
            if file.is_symlink() or not file.resolve().is_relative_to(root.resolve()):
                raise ValueError("프로젝트 외부 Python 경로")
            mod = Module(root, file)
            modules[mod.path[:-3].replace("/", ".")] = mod

    def target(module, name):
        if name in module.functions:
            return module, name
        first, _, rest = name.partition(".")
        if first in module.aliases:
            link = module.aliases[first] + ("." + rest if rest else "")
            path, _, symbol = link.rpartition(".")
            if path in modules and symbol in modules[path].functions:
                return modules[path], symbol
        return None

    contracts={}

    def contract(module, name):
        return function_contract(module,name,target,contracts)[0]

    def unit_detail(entry, entry_name):
        steps, logs, unresolved = [], {}, set()
        visited, step_conditions = set(), {}
        incoming = defaultdict(list)

        def add_step(module, node, owner, title, conditions):
            identity = (module.path, node.lineno, title)
            if identity in step_conditions:
                index, alternatives = step_conditions[identity]
                alternatives.add(" · ".join(conditions))
                steps[index]["condition"] = "" if "" in alternatives else " 또는 ".join(sorted(alternatives))
                return
            step_conditions[identity] = (len(steps), {" · ".join(conditions)})
            steps.append(dict(title=title, condition=" · ".join(conditions), path=module.path,
                              symbol=owner,line=node.lineno,endLine=node.end_lineno,
                              code=code_excerpt(module,node,owner),contract=contract(module,owner)))

        def walk(module, owner, depth):
            key = (module.path,owner)
            if key in visited:
                return
            visited.add(key)
            runner = key == ("core/util/unit_run.py","unit")
            fn_node = module.functions[owner]
            args = {a.arg for a in (*fn_node.args.posonlyargs, *fn_node.args.args, *fn_node.args.kwonlyargs)}
            dynamic = {part.name for part in ast.walk(fn_node) if isinstance(part, FUNCTION) and part is not fn_node}
            for part in ast.walk(fn_node):
                if isinstance(part,ast.Assign) and isinstance(part.value,(ast.Lambda,ast.Subscript)):
                    dynamic.update(t.id for t in part.targets if isinstance(t,ast.Name))
            for call, conditions in module.callees(owner):
                name = dotted(call.func)
                base, _, method = name.rpartition(".")
                if method in LEVELS and base in ("log", "logger", "logging"):
                    source = call.args[0] if call.args else next((kw.value for kw in call.keywords if kw.arg=="msg"), None)
                    text = template(source)
                    if text is None:
                        unresolved.add(f"{module.path}:{call.lineno} · 실행 시 결정되는 로그 문구")
                        continue
                    if PRIVATE_LITERAL.search(text):
                        text = "경로 또는 개인 식별값이 포함된 로그 형식 · 원본 줄 참조"
                    kind = log_kind(method.upper(), text, runner)
                    at = (module.path, call.lineno)
                    logs[at] = (key, conditions, dict(level=method.upper(), text=text, kind=kind, path=module.path, line=call.lineno))
                    if kind=="summary" and depth<=1:
                        add_step(module,call,owner,"처리 결과를 집계해 기록한다",conditions)
                    elif "BL 없음(Case2)" in text and depth<=1:
                        add_step(module,call,owner,text.split(" — ")[-1],conditions)
                    continue
                dest = target(module,name)
                if not dest:
                    if (owner == "_execute_archive_operation" and name == "OSError" and call.args
                            and template(call.args[0]) == "이동 후 원본/대상 상태 검증 실패"):
                        add_step(module,call,owner,"이동 후 원본과 대상의 상태를 확인한다",conditions)
                    if name in args or name in dynamic or isinstance(call.func, (ast.Call, ast.Subscript)):
                        unresolved.add(f"{module.path}:{call.lineno} · 동적 호출 대상")
                    continue
                other, fn = dest
                ref = (other.path,fn)
                incoming[ref].append(conditions)
                if ref==("core/util/unit_run.py","unit"):
                    walk(other,fn,depth+1)
                    continue
                # Include direct workflow helpers, expanding the delegated browser launch and archive routines.
                business_call = depth<=1 or (owner in ("build_edge_driver", "_archive_item", "_execute_archive_operation", "_build_archive_operations") and depth<=3)
                if not runner and business_call:
                    title = other.roles.get(fn)
                    if entry.path.endswith("_10_cleanup.py") and fn in ("archive_completed_input_files","_archive_item","_record_archive_failure","_record_archive_transfer"):
                        title = None
                    if title and fn not in ("_prepare_unit_input","_archive_summary","_update_common","_update_items"):
                        add_step(other,other.functions[fn],fn,title,conditions)
                walk(other,fn,depth+1)

        walk(entry,entry_name,0)
        if not steps:
            fn=entry.functions[entry_name]
            add_step(entry,fn,entry_name,entry.roles.get(entry_name,entry_name+" 함수 실행"),())
        log_rows=[]
        for key, guards, row in logs.values():
            upstream=incoming[key]
            if guards:
                condition=" · ".join(guards)
            elif key==("core/util/unit_run.py","unit"):
                condition="Unit 진입 시"
            elif upstream and all(upstream):
                condition=" 또는 ".join(dict.fromkeys(" · ".join(path) for path in upstream))
            else:
                condition=key[1]+" 실행 중"
            if key==("core/util/unit_run.py","unit") and "종료" in row["text"]:
                condition="Unit 종료 시 · ok는 예외 없이 반환했음을 뜻함"
            log_rows.append(dict(condition=condition,**row))
        return dict(steps=steps,logs=log_rows,unresolved=sorted(unresolved),contract=contract(entry,entry_name))

    return {key:unit_detail(modules[path[:-3].replace("/",".")],symbol)
            for key,(path,symbol) in bindings.items() if ".u" in key}
