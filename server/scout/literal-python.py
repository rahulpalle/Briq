"""Reduce a single small Python function on literal inputs, or abstain.

The caller passes source as data on stdin. Never import a submitted module,
evaluate a code object, resolve an arbitrary attribute or call a user value.
"""
import ast
import json
import math
import operator
import sys


def require(ok):
    if not ok:
        raise ValueError()


def check(value, depth=0, remaining=4096):
    require(depth < 12 and remaining > 0)
    if type(value) in (list, tuple, dict):
        require(len(value) <= 256)
        for item in (value.items() if type(value) is dict else value):
            remaining = check(item, depth + 1, remaining)
    elif type(value) is str:
        remaining -= len(value)
    elif type(value) is int:
        require(abs(value) <= 10**12)
    elif type(value) is float:
        require(math.isfinite(value))
    else:
        require(value is None or type(value) is bool)
    require(remaining > 0)
    return remaining - 1


def limited_range(*args):
    result = range(*args)
    require(len(result) <= 256)
    return result


def between(op, a, b):
    if isinstance(op, ast.Mult) and (type(a) in (list, tuple, str) or type(b) in (list, tuple, str)):
        seq, count = (a, b) if type(b) is int else (b, a)
        require(type(count) is int and abs(count) <= 256 and len(seq)*count <= 4096)
    if isinstance(op, ast.Mod):
        require(type(a) in (int, float))
    return {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
            ast.Div: operator.truediv, ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod}[type(op)](a, b)


# Bind descriptors here. A name in the input can only select an entry.
METHODS = {
    str: (str.lower, str.upper, str.title, str.swapcase, str.capitalize,
          str.strip, str.lstrip, str.rstrip, str.isalpha, str.isnumeric,
          str.isdigit, str.isdecimal, str.islower, str.isupper, str.isspace, str.isalnum,
          str.istitle, str.isidentifier, str.casefold, str.center, str.ljust, str.rjust,
          str.isascii, str.startswith, str.endswith, str.split, str.rsplit,
          str.splitlines, str.join, str.replace, str.find, str.rfind, str.index,
          str.rindex, str.count, str.partition, str.rpartition, str.zfill),
    list: (list.copy, list.append, list.extend, list.clear, list.remove,
           list.insert, list.count, list.index, list.pop, list.reverse, list.sort),
    dict: (dict.copy, dict.get, dict.clear, dict.update, dict.pop, dict.popitem, dict.setdefault),
    tuple: (tuple.count, tuple.index)
}
FUNCTIONS = {f.__name__: f for f in (str, int, bool, float, list, tuple, dict,
                                      abs, len, all, any, sum, min, max, sorted, ord, chr)}
COMPARE = {ast.Gt: operator.gt, ast.Lt: operator.lt, ast.GtE: operator.ge, ast.LtE: operator.le,
           ast.Eq: operator.eq, ast.NotEq: operator.ne, ast.In: lambda x, y: x in y,
           ast.NotIn: lambda x, y: x not in y}


class MissingItem(Exception):
    # Only catch errors explicitly raised by an allowed lookup. The reducer's
    # resource limits, unsupported syntax and validation errors must propagate.
    pass


class Returned(Exception):
    pass


class Reducer:
    def __init__(self):
        self.scope = {}
        self.budget = 6000

    def tick(self):
        self.budget -= 1
        require(self.budget >= 0)

    def value(self, node):
        self.tick()
        result = self.reduce(node)
        check(result)
        return result

    def sequence(self, node):
        if isinstance(node, ast.Call) and not node.keywords:
            if isinstance(node.func, ast.Name) and node.func.id not in self.scope:
                if node.func.id == 'map' and len(node.args) == 2:
                    convert, source = node.args
                    require(isinstance(convert, ast.Name) and convert.id not in self.scope)
                    require(convert.id in ('str', 'int', 'bool', 'float', 'abs', 'len'))
                    items = list(self.sequence(source))
                    check(items)
                    mapped = []
                    for item in items:
                        self.tick()
                        mapped.append(FUNCTIONS[convert.id](item))
                        check(mapped)
                    return mapped
                if node.func.id == 'range':
                    return limited_range(*(self.value(arg) for arg in node.args))
                if node.func.id == 'reversed' and len(node.args) == 1:
                    return reversed(self.value(node.args[0]))
                if node.func.id == 'enumerate':
                    return enumerate(*(self.value(arg) for arg in node.args))
            if isinstance(node.func, ast.Attribute) and not node.args:
                owner = self.value(node.func.value)
                if type(owner) is dict:
                    return {'items': dict.items, 'keys': dict.keys, 'values': dict.values}[node.func.attr](owner)
        return self.value(node)

    def sort_call(self, node):
        # Only the built-in sort operations accept these keywords. Restrict
        # keys to a pure projection over the current element. The projection
        # is interpreted within the existing size and operation limits.
        if isinstance(node.func, ast.Name) and node.func.id == 'sorted':
            require('sorted' not in self.scope and len(node.args) == 1)
            items = list(self.sequence(node.args[0]))
            in_place = False
        else:
            require(isinstance(node.func, ast.Attribute) and node.func.attr == 'sort' and not node.args)
            items = self.value(node.func.value)
            require(type(items) is list)
            in_place = True
        check(items)
        keywords = {kw.arg: kw.value for kw in node.keywords}
        require(len(keywords) == len(node.keywords) and keywords.keys() <= {'reverse', 'key'})
        reverse = keywords.get('reverse')
        if reverse is not None:
            require(isinstance(reverse, ast.Constant) and type(reverse.value) is bool)
        projection = keywords.get('key')
        key = None
        if projection is not None:
            require(isinstance(projection, ast.Lambda))
            args = projection.args
            require(len(args.args) == 1 and not (args.vararg or args.kwarg or args.posonlyargs
                    or args.kwonlyargs or args.defaults))
            binding = args.args[0].arg
            allowed = {'abs', 'len', 'str', 'int', 'float'}
            for part in ast.walk(projection.body):
                require(isinstance(part, (ast.Name, ast.Load, ast.Constant, ast.Call, ast.Subscript)))
                if isinstance(part, ast.Name):
                    require(part.id == binding or (part.id in allowed and part.id not in self.scope))
                if isinstance(part, ast.Call):
                    require(isinstance(part.func, ast.Name) and part.func.id != binding
                            and part.func.id in allowed and len(part.args) == 1 and not part.keywords)

            def key(item):
                outer, self.scope = self.scope, {binding: item}
                try:
                    return self.value(projection.body)
                finally:
                    self.scope = outer
        items.sort(key=key, reverse=reverse.value if reverse else False)
        return None if in_place else items

    def reduce(self, node):
        if isinstance(node, ast.Constant):
            return node.value
        if isinstance(node, ast.Name):
            return self.scope[node.id]
        if isinstance(node, ast.JoinedStr):
            parts = []
            for part in node.values:
                if isinstance(part, ast.FormattedValue):
                    require(part.format_spec is None and part.conversion in (-1, 115, 114))
                    val = self.value(part.value)
                    require(type(val) in (bool, int, float, str) or val is None)
                    parts.append(repr(val) if part.conversion == 114 else str(val))
                else:
                    require(isinstance(part, ast.Constant) and type(part.value) is str)
                    parts.append(part.value)
                check(parts)
            return ''.join(parts)
        if isinstance(node, (ast.List, ast.Tuple)):
            return (list if isinstance(node, ast.List) else tuple)(self.value(e) for e in node.elts)
        if isinstance(node, ast.Dict):
            result = {}
            for key, val in zip(node.keys, node.values):
                if key is None:
                    mapping = self.value(val)
                    require(type(mapping) is dict)
                    result.update(mapping)
                else:
                    k = self.value(key)
                    result[k] = self.value(val)
                check(result)
            return result
        if isinstance(node, ast.Subscript):
            owner = self.value(node.value)
            if isinstance(node.slice, ast.Slice):
                s = node.slice
                require(type(owner) in (str, list, tuple))
                return owner[slice(*(self.value(p) if p else None for p in (s.lower, s.upper, s.step)))]
            return owner[self.value(node.slice)]
        if isinstance(node, ast.UnaryOp):
            return {ast.USub: operator.neg, ast.UAdd: operator.pos, ast.Not: operator.not_}[type(node.op)](self.value(node.operand))
        if isinstance(node, ast.BinOp):
            return between(node.op, self.value(node.left), self.value(node.right))
        if isinstance(node, ast.Compare):
            left = self.value(node.left)
            for op, right_node in zip(node.ops, node.comparators):
                right = self.value(right_node)
                if not COMPARE[type(op)](left, right):
                    return False
                left = right
            return True
        if isinstance(node, ast.BoolOp):
            for part in node.values:
                result = self.value(part)
                if bool(result) == isinstance(node.op, ast.Or):
                    break
            return result
        if isinstance(node, ast.IfExp):
            return self.value(node.body if self.value(node.test) else node.orelse)
        if isinstance(node, ast.ListComp) and len(node.generators) == 1:
            gen = node.generators[0]
            require(not gen.is_async)
            outer, self.scope = self.scope, self.scope.copy()
            output = []
            for item in self.sequence(gen.iter):
                self.assign(gen.target, item)
                if all(self.value(cond) for cond in gen.ifs):
                    output.append(self.value(node.elt))
                    check(output)
            self.scope = outer
            return output
        if isinstance(node, ast.Call) and node.keywords:
            return self.sort_call(node)
        if isinstance(node, ast.Call) and not node.keywords:
            if isinstance(node.func, ast.Name) and node.func.id not in self.scope:
                # Materialize a generator only for a single pass over a bounded
                # sequence of numbers. Reject mutations and arbitrary calls.
                if node.func.id == 'sum' and len(node.args) == 1 and isinstance(node.args[0], ast.GeneratorExp):
                    expr = node.args[0]
                    require(not any(isinstance(t, ast.Attribute) for t in ast.walk(expr)))
                    return sum(self.value(ast.ListComp(elt=expr.elt, generators=expr.generators)))
                fn = FUNCTIONS[node.func.id]
                if fn in (list, tuple, dict, min, max, all, any, sum, sorted) and len(node.args) == 1:
                    return fn(self.sequence(node.args[0]))
                return fn(*(self.value(arg) for arg in node.args))
            if isinstance(node.func, ast.Attribute):
                if (isinstance(node.func.value, ast.Name) and node.func.value.id == 'dict'
                        and 'dict' not in self.scope and node.func.attr == 'fromkeys' and len(node.args) in (1, 2)):
                    return dict.fromkeys(*(self.value(arg) for arg in node.args))
                owner = self.value(node.func.value)
                fn = next(f for f in METHODS[type(owner)] if f.__name__ == node.func.attr)
                if fn is str.join:
                    require(len(node.args) == 1)
                    items = list(self.sequence(node.args[0]))
                    check(items)
                    require(len(owner)*max(len(items)-1, 0) + sum(map(len, items)) <= 4096)
                    return str.join(owner, items)
                args = [self.value(arg) for arg in node.args]
                check(owner)
                if fn in (str.zfill, str.ljust, str.rjust, str.center):
                    require(1 <= len(args) <= 2 and type(args[0]) is int and abs(args[0]) < 4096)
                if fn is str.replace:
                    require(len(args) >= 2 and len(owner) + owner.count(args[0])*len(args[1]) <= 4096)
                try:
                    result = fn(owner, *args)
                except ValueError as exc:
                    if fn in (list.index, tuple.index, str.index, str.rindex):
                        raise MissingItem() from exc
                    raise
                check(owner)
                return result
        raise ValueError()

    def assign(self, target, value):
        check(value)
        if isinstance(target, ast.Name):
            self.scope[target.id] = value
        elif isinstance(target, ast.Tuple):
            require(len(target.elts) == len(value))
            for item, part in zip(target.elts, value):
                self.assign(item, part)
        elif isinstance(target, ast.Subscript):
            owner = self.value(target.value)
            owner[self.value(target.slice)] = value
            check(owner)
        else:
            raise ValueError()

    def block(self, nodes, looping=False):
        for s in nodes:
            self.tick()
            if isinstance(s, ast.Assign) and len(s.targets) == 1:
                self.assign(s.targets[0], self.value(s.value))
            elif isinstance(s, ast.AugAssign) and isinstance(s.target, ast.Name):
                left = self.value(s.target)
                if type(left) is list and isinstance(s.op, ast.Add):
                    extra = list(self.sequence(s.value))
                    require(len(left)+len(extra) <= 256)
                    left.extend(extra)  # Preserve aliases for list += iterable.
                    check(left)
                else:
                    require(type(left) in (str, int, float))
                    self.assign(s.target, between(s.op, left, self.value(s.value)))
            elif isinstance(s, ast.Try):
                require(len(s.handlers) == 1 and not (s.finalbody or s.orelse))
                handler = s.handlers[0]
                require(isinstance(handler.type, ast.Name) and handler.type.id == 'ValueError'
                        and handler.type.id not in self.scope and not handler.name
                        and len(handler.body) == 1 and isinstance(handler.body[0], ast.Pass))
                try:
                    if self.block(s.body, looping):
                        return True
                except MissingItem:
                    pass
            elif isinstance(s, ast.Delete) and len(s.targets) == 1:
                target = s.targets[0]
                require(isinstance(target, ast.Subscript))
                owner = self.value(target.value)
                require(type(owner) in (dict, list))
                del owner[self.value(target.slice)]
            elif isinstance(s, ast.Expr):
                self.value(s.value)
            elif isinstance(s, ast.Return):
                raise Returned(self.value(s.value) if s.value else None)
            elif isinstance(s, ast.If):
                if self.block(s.body if self.value(s.test) else s.orelse, looping):
                    return True
            elif isinstance(s, ast.For) and not s.orelse:
                for item in self.sequence(s.iter):
                    self.assign(s.target, item)
                    if self.block(s.body, True):
                        break
            elif isinstance(s, ast.While) and not s.orelse:
                while self.value(s.test):
                    if self.block(s.body, True):
                        break
            elif isinstance(s, ast.Break) and looping:
                return True
            else:
                raise ValueError()

    def solve(self, source):
        printed = type(source) is dict and set(source) == {'printed'}
        if printed:
            source = source['printed']
        require(type(source) is str)
        require(len(source) <= 4000)
        tree = ast.parse(source)
        require(sum(1 for _ in ast.walk(tree)) <= 400)
        if printed:
            # Use the same allowlisted AST operations as function bodies.
            # No execution, imports, multiple outputs, or custom formatting.
            *prefix, last = tree.body
            require(len(prefix) <= 24 and isinstance(last, ast.Expr))
            call = last.value
            require(isinstance(call, ast.Call) and isinstance(call.func, ast.Name)
                    and call.func.id == 'print' and not call.keywords and len(call.args) == 1)
            require(all(isinstance(s, (ast.Assign, ast.AugAssign, ast.Expr)) for s in prefix))
            require(not any(isinstance(n, ast.Name) and n.id == 'print'
                            for s in prefix for n in ast.walk(s)))
            self.block(prefix)
            value = self.value(call.args[0])
            check(value)
            output = str(value)
            require(output and output.strip() == output and output.isprintable())
            return output
        if len(tree.body) == 1 and isinstance(tree.body[0], ast.Expr):
            return repr(self.value(tree.body[0].value))
        *prefix, definition, statement = tree.body
        require(isinstance(definition, ast.FunctionDef) and not definition.decorator_list)
        require(len(prefix) <= 8)
        for assignment in prefix:
            require(isinstance(assignment, ast.Assign) and len(assignment.targets) == 1)
            target = assignment.targets[0]
            require(isinstance(target, ast.Name) and target.id != definition.name)
            require(all(isinstance(n, (ast.Constant, ast.BinOp, ast.UnaryOp, ast.operator,
                                       ast.unaryop)) for n in ast.walk(assignment.value)))
            self.assign(target, self.value(assignment.value))
        # Never confuse an unbound local with a module constant or an exception name.
        locals_written = {n.id for n in ast.walk(definition)
                          if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)}
        require(not locals_written.intersection(self.scope))
        require('ValueError' not in locals_written and definition.name != 'ValueError')
        args = definition.args
        require(not (args.vararg or args.kwarg or args.kwonlyargs or args.defaults or args.posonlyargs))
        require(isinstance(statement, ast.Expr) and isinstance(statement.value, ast.Call))
        call = statement.value
        require(isinstance(call.func, ast.Name) and call.func.id == definition.name and not call.keywords)
        names = [arg.arg for arg in args.args]
        require(len(set(names)) == len(names) == len(call.args))
        # A parameter can shadow a built-in. Calls always check the current
        # scope before resolving a function, and a bound value is never callable.
        require(definition.name not in FUNCTIONS)
        require(definition.name not in ('map', 'range', 'enumerate', 'reversed'))
        values = [self.value(arg) for arg in call.args]
        self.scope.update(zip(names, values))
        try:
            self.block(definition.body)
        except Returned as answer:
            check(answer.args[0])
            return repr(answer.args[0])
        return 'None'


if __name__ == '__main__':
    for line in sys.stdin.buffer:
        try:
            answer = Reducer().solve(json.loads(line))
        except Exception:
            answer = None
        print(json.dumps(answer), flush=True)
