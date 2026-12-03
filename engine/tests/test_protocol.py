import json
import math
from io import StringIO

import pytest
import sympy as sp
from mathforge_engine.protocol import dispatch, serve
from mathforge_engine.expressions import parse_notebook_expression


def test_health_has_version_and_capabilities():
    response = dispatch({"id": "health-1", "operation": "health"})
    assert response["ok"] is True
    assert response["id"] == "health-1"
    assert "symbolic.simplify" in response["result"]["capabilities"]


def test_simplify_returns_exact_and_latex():
    response = dispatch({"id": 7, "operation": "symbolic.simplify", "expression": "(x^2 - 1)/(x - 1)"})
    assert response["ok"] is True
    assert response["result"] == {"exact": "x + 1", "latex": "x + 1", "approximate": False, "warning": None}


def test_rejects_python_execution_syntax():
    response = dispatch({"id": "unsafe", "operation": "symbolic.simplify", "expression": "__import__('os')"})
    assert response["ok"] is False
    assert response["error"]["code"] == "invalid_expression"


def test_json_lines_round_trip():
    source = StringIO('{"id":"a","operation":"health"}\n')
    destination = StringIO()
    serve(source, destination)
    assert json.loads(destination.getvalue())["id"] == "a"


def test_json_lines_protocol_stays_clean_for_repeated_success_and_error_requests():
    source = StringIO(
        '{"id":"one","operation":"symbolic.simplify","expression":"sum(k^2,k,1,5)"}\n'
        '{"id":"bad","operation":"symbolic.simplify","expression":"sum(k,k,1.5,5)"}\n'
        '{"id":"two","operation":"symbolic.simplify","expression":"sum(k^2,k,1,5)"}\n'
    )
    destination = StringIO()
    serve(source, destination)
    lines = destination.getvalue().splitlines()
    assert len(lines) == 3
    responses = [json.loads(line) for line in lines]
    assert [response["id"] for response in responses] == ["one", "bad", "two"]
    assert responses[0]["result"]["exact"] == responses[2]["result"]["exact"] == "55"
    assert responses[1]["ok"] is False


@pytest.mark.parametrize(("expression", "expected"), [
    ("sum(k^2,k,1,5)", "55"),
    ("sum(n,n,1,10)", "55"),
    ("sum(i^3,i,1,4)", "100"),
    ("sum(2k,k,1,3)", "12"),
    ("sum((k+1)^2,k,1,5)", "90"),
    ("sum(sqrt(k^2),k,1,3)", "6"),
    ("sum(1/k,k,1,3)", "11/6"),
    ("sum(sum(i,i,1,k),k,1,3)", "10"),
    ("sum(k,k,1,3)+sum(k,k,1,2)", "9"),
])
def test_restricted_summation_evaluates_exactly(expression, expected):
    result = dispatch({"id": "sum", "operation": "symbolic.simplify", "expression": expression})
    assert result["ok"] is True
    assert result["result"]["exact"] == expected
    assert result["result"]["approximate"] is False


@pytest.mark.parametrize(("x", "expected"), [(-3, "-6"), (-2, "-3"), (-1, "-1"), (0, "0"), (1, "1"), (2, "3"), (3, "6")])
def test_oriented_negative_upper_bound_sum_matches_notebook_evaluation(x, expected):
    result = dispatch({"id": f"oriented-sum-{x}", "operation": "symbolic.simplify",
                       "expression": "sum(n,n,0,x)", "context": [f"x={x}"]})
    assert result["ok"] is True, result
    assert result["result"]["exact"] == expected


def test_oriented_sum_definition_recalculates_at_both_sides_of_zero():
    definition = "f(x)=sum(n,n,0,x)"
    definition_result = dispatch({"id": "oriented-sum-definition", "operation": "symbolic.simplify", "expression": definition})
    assert definition_result["ok"] is True, definition_result
    for x, expected in [(-3, "-6"), (-1, "-1"), (0, "0"), (3, "6")]:
        result = dispatch({"id": f"oriented-sum-call-{x}", "operation": "symbolic.simplify",
                           "expression": f"f({x})", "context": [definition]})
        assert result["ok"] is True, result
        assert result["result"]["exact"] == expected


def test_summation_works_in_definitions_and_checks_its_index_and_bounds():
    definition = dispatch({"id": "function-sum", "operation": "symbolic.simplify", "expression": "f(n)=sum(k^2,k,1,n)"})
    assert definition["ok"] is True
    call = dispatch({"id": "function-sum-call", "operation": "symbolic.simplify", "expression": "f(5)", "context": ["f(n)=sum(k^2,k,1,n)"]})
    assert call["ok"] is True and call["result"]["exact"] == "55"
    fractional_bound = dispatch({"id": "fractional-bound", "operation": "symbolic.simplify", "expression": "sum(k,k,1.5,5)"})
    assert fractional_bound["ok"] is False
    assert "bounds must be integers" in fractional_bound["error"]["message"]
    invalid_index = dispatch({"id": "invalid-index", "operation": "symbolic.simplify", "expression": "sum(k,1,1,5)"})
    assert invalid_index["ok"] is False
    assert "variable name" in invalid_index["error"]["message"]


def test_function_definition_with_symbolic_sum_reproduces_reported_failure():
    # Exact restricted syntax emitted by the frontend normalization regression.
    expression = "f(x)=x*(sum(10^((abs(log10(x))*n+1)),n,0,c-1))"
    response = dispatch({"id": "reported-function-sum", "operation": "symbolic.simplify",
                         "expression": expression, "context": ["c=3"]})
    assert response["ok"] is True, response
    value = dispatch({"id": "reported-function-call", "operation": "symbolic.simplify",
                      "expression": "f(2)", "context": ["c=3", expression]})
    assert value["ok"] is True, value
    assert value["result"]["exact"] == "140"


@pytest.mark.parametrize(("expression", "expected"), [
    ("floor(3/2)", "1"), ("floor(-3/2)", "-2"), ("floor(2)", "2"),
    ("ceil(3/2)", "2"), ("ceil(-3/2)", "-1"), ("ceil(2)", "2"),
    ("floor(x)", "floor(x)"), ("ceil(x+1/2)", "ceiling(x + 1/2)"),
    ("sum(floor(n/2),n,1,4)", "4"),
])
def test_restricted_floor_ceiling_evaluation(expression, expected):
    response = dispatch({"id": "rounding", "operation": "symbolic.simplify", "expression": expression})
    assert response["ok"] is True, response
    assert response["result"]["exact"] == expected


@pytest.mark.parametrize(("expression", "expected"), [
    ("product(k,k,1,5)", "120"),
    ("product(2k,k,1,3)", "48"),
    ("product(k^2,k,1,3)", "36"),
    ("product(product(i+j,j,1,4),i,1,3)", "36288000"),
    ("sum(product(j,j,1,k),k,1,3)", "9"),
    ("2*product(k,k,1,4)", "48"),
])
def test_restricted_products_evaluate_exactly(expression, expected):
    response = dispatch({"id": "product", "operation": "symbolic.simplify", "expression": expression})
    assert response["ok"] is True, response
    assert response["result"]["exact"] == expected


def test_symbolic_products_and_function_definitions_keep_index_scope():
    symbolic = dispatch({"id": "symbolic-product", "operation": "symbolic.simplify",
                         "expression": "product(k+1,k,1,n)"})
    assert symbolic["ok"] is True
    assert "RisingFactorial" in symbolic["result"]["exact"]
    definition = dispatch({"id": "product-function", "operation": "symbolic.simplify",
                            "expression": "f(n)=product(k,k,1,n)"})
    assert definition["ok"] is True
    called = dispatch({"id": "product-function-call", "operation": "symbolic.simplify",
                       "expression": "f(5)", "context": ["f(n)=product(k,k,1,n)"]})
    assert called["ok"] is True
    assert called["result"]["exact"] == "120"
    scoped = dispatch({"id": "product-scope", "operation": "symbolic.simplify",
                       "expression": "product(k,k,1,3)+k"})
    assert scoped["ok"] is True
    assert scoped["result"]["exact"] == "k + 6"


@pytest.mark.parametrize("expression", [
    "product(k,k,1.5,5)", "product(k,k,1,5.5)", "product(k,1,1,5)",
    "product(k,k,1)", "product([k],k,1,5)",
])
def test_products_reject_invalid_bounds_indices_and_bodies(expression):
    response = dispatch({"id": "bad-product", "operation": "symbolic.simplify", "expression": expression})
    assert response["ok"] is False


def test_vector_dot_operator_uses_existing_restricted_dot_implementation():
    for expression, expected in [
        ("dot([1;2;3],[4;5;6])", "32"),
        ("dot([1/2;2/3],[2;3])", "3"),
        ("2*dot([a;b],[c;d])", "2*a*c + 2*b*d"),
        ("dot([1;2]+[3;4],[5;6])", "56"),
        ("dot([1;2],[3;4])+1", "12"),
    ]:
        response = dispatch({"id": "dot", "operation": "symbolic.simplify", "expression": expression})
        assert response["ok"] is True, response
        assert response["result"]["exact"] == expected
    compatibility = dispatch({"id": "dot-function", "operation": "symbolic.simplify",
                               "expression": "dot([1;2],[3;4])"})
    assert compatibility["result"]["exact"] == "11"


@pytest.mark.parametrize("expression", [
    "dot(2,3)", "dot([1,2;3,4],[1,2;3,4])", "dot([1;2],[3;4;5])", "dot([],[1])",
])
def test_vector_dot_rejects_scalars_matrices_and_incompatible_vectors(expression):
    response = dispatch({"id": "invalid-dot", "operation": "symbolic.simplify", "expression": expression})
    assert response["ok"] is False
    assert "dot" in response["error"]["message"].lower()


def test_matrix_multiplication_remains_separate_from_vector_dot():
    product = dispatch({"id": "matrix-product", "operation": "symbolic.simplify",
                        "expression": "[1,2;3,4]*[5,6;7,8]"})
    assert product["ok"] is True
    assert product["result"]["exact"] == "[19, 22; 43, 50]"


@pytest.mark.parametrize(("expression", "expected"), [
    ("factorial(0)", "1"), ("factorial(1)", "1"), ("factorial(5)", "120"),
    ("factorial(3)+factorial(4)", "30"), ("factorial(n+1)", "factorial(n + 1)"),
    ("2factorial(n)", "2*factorial(n)"),
    ("sum(factorial(n),n,1,5)", "153"),
])
def test_restricted_factorial(expression, expected):
    result = dispatch({"id": "factorial", "operation": "symbolic.simplify", "expression": expression})
    assert result["ok"] is True, result
    assert result["result"]["exact"].replace(" ", "") == expected.replace(" ", "")


@pytest.mark.parametrize("expression", ["factorial(-1)", "factorial(1.5)", "factorial(1/2)", "factorial([1,2])"])
def test_factorial_rejects_invalid_arguments(expression):
    response = dispatch({"id": "bad-factorial", "operation": "symbolic.simplify", "expression": expression})
    assert response["ok"] is False
    assert "nonnegative integer" in response["error"]["message"]


def test_factorials_work_in_user_defined_function_bodies_and_calls():
    definition = "f(n)=2*factorial(n)"
    saved = dispatch({"id": "factorial-function", "operation": "symbolic.simplify", "expression": definition})
    assert saved["ok"] is True, saved
    assert saved["result"]["exact"] == "f(n) = 2*factorial(n)"
    called = dispatch({"id": "factorial-function-call", "operation": "symbolic.simplify",
                       "expression": "f(5)", "context": [definition]})
    assert called["ok"] is True, called
    assert called["result"]["exact"] == "240"
    symbolic = dispatch({"id": "symbolic-factorial-function", "operation": "symbolic.simplify",
                         "expression": "f(n)", "context": [definition]})
    assert symbolic["ok"] is True, symbolic
    assert symbolic["result"]["exact"] == "2*factorial(n)"


def test_factorial_mathlive_function_definition_then_invocation():
    # MathLive serialization normalizes f(x)=x! to the restricted call below.
    definition = "f(x)=factorial(x)"
    saved = dispatch({"id": "factorial-definition", "operation": "symbolic.simplify", "expression": definition})
    assert saved["ok"] is True, saved
    assert saved["result"]["exact"] == "f(x) = factorial(x)"
    result = dispatch({"id": "factorial-definition-call", "operation": "symbolic.simplify",
                       "expression": "f(5)", "context": [definition]})
    assert result["ok"] is True, result
    assert result["result"]["exact"] == "120"


def test_adjacent_defined_variables_split_only_when_the_whole_name_is_unknown():
    definitions = ["a=5", "b=10"]
    function = "f(x)=abx"
    saved = dispatch({"id": "adjacent-variable-function", "operation": "symbolic.simplify",
                      "expression": function, "context": definitions})
    assert saved["ok"] is True, saved
    result = dispatch({"id": "adjacent-variable-function-call", "operation": "symbolic.simplify",
                       "expression": "f(2)", "context": [*definitions, function]})
    assert result["ok"] is True, result
    assert result["result"]["exact"] == "100"

    exact_multi = dispatch({"id": "exact-multiname", "operation": "symbolic.simplify",
                            "expression": "ab", "context": ["a=5", "b=10", "ab=7"]})
    assert exact_multi["ok"] is True, exact_multi
    assert exact_multi["result"]["exact"] == "7"
    speed = dispatch({"id": "speed-name", "operation": "symbolic.simplify",
                      "expression": "speed", "context": ["speed=11"]})
    assert speed["ok"] is True and speed["result"]["exact"] == "11"


def test_factorial_in_variable_bound_sum_uses_notebook_value():
    normalized_sum = "sum(factorial(n),n,0,x)"
    response = dispatch({"id": "variable-bound-factorial-sum", "operation": "symbolic.simplify",
                         "expression": normalized_sum, "context": ["x=5"]})
    assert response["ok"] is True, response
    assert response["result"]["exact"] == "154"


def test_nested_and_nth_roots_use_the_restricted_symbolic_parser():
    response = dispatch({
        "id": "roots",
        "operation": "symbolic.simplify",
        "expression": "sqrt(nthroot(64, 3))",
    })
    assert response["ok"] is True
    assert response["result"]["exact"] == "2"


def test_mathlive_determinant_delimiters_reach_sympy_matrix_evaluation():
    # Frontend normalization of `\\det\\left(\\left\\lbrack5,5;5,5\\right\\rbrack\\right)`.
    response = dispatch({"id": "det-mathlive", "operation": "symbolic.simplify", "expression": "det([5,5;5,5])"})
    assert response["ok"] is True
    assert response["result"]["exact"] == "0"
    assert response["result"]["latex"] == "0"


def test_inverse_trigonometric_functions_are_restricted_and_exact():
    asin = dispatch({"id": "asin", "operation": "symbolic.simplify", "expression": "asin(1)"})
    acos = dispatch({"id": "acos", "operation": "symbolic.simplify", "expression": "arccos(0)"})
    atan = dispatch({"id": "atan", "operation": "symbolic.simplify", "expression": "atan(1)"})
    assert [asin["result"]["exact"], acos["result"]["exact"], atan["result"]["exact"]] == ["pi/2", "pi/2", "pi/4"]


def test_piecewise_expression_evaluates_and_graphs_discontinuities_with_safe_conditions():
    source = "piecewise(-x,x<0,x,x>=0,0)"
    assert parse_notebook_expression(source).subs(sp.Symbol("x"), -2) == 2
    graph = dispatch({"id": "piecewise", "operation": "visualize.graph2d", "expression": source,
                      "options": {"xRange": [-2, 2], "yRange": [-2, 2], "samples": 41}})
    assert graph["ok"] is True
    points = graph["result"]["series"][0]["points"]
    assert points[10][1] == pytest.approx(1)
    assert points[30][1] == pytest.approx(1)


def test_infinity_constant_and_function_arity_are_validated():
    infinity = dispatch({"id": "infinity", "operation": "symbolic.simplify", "expression": "infinity"})
    assert infinity["ok"] is True
    assert infinity["result"]["exact"] == "oo"

    invalid = dispatch({"id": "arity", "operation": "symbolic.simplify", "expression": "nthroot(x)"})
    assert invalid["ok"] is False
    assert "expects 2 argument" in invalid["error"]["message"]


def test_decimal_results_are_marked_as_approximate():
    response = dispatch({"id": "decimal", "operation": "symbolic.simplify", "expression": "0.1+0.2"})
    assert response["ok"] is True
    assert response["result"]["approximate"] is True
    assert "numerical approximation" in response["result"]["warning"]


def test_rational_results_remain_exact():
    response = dispatch({"id": "rational", "operation": "symbolic.simplify", "expression": "1/3"})
    assert response["result"]["approximate"] is False
    assert response["result"]["exact"] == "1/3"


def test_assignment_and_variable_dependent_complex_reproduction():
    first = dispatch({"id": "assignment", "operation": "symbolic.simplify", "expression": "x=5", "context": []})
    assert first["ok"] is True
    assert first["result"]["exact"] == "x = 5"

    # This is the normalized MathLive source for the screenshot expression.
    expression = "5* cos(x* ((pi)/(180)))+i* 5* sin(x* ((pi)/(180)))"
    second = dispatch({"id": "dependent", "operation": "symbolic.simplify", "expression": expression, "context": ["x=5"]})
    assert second["ok"] is True
    numeric = complex(parse_notebook_expression(expression, ["x=5"]).evalf(12))
    assert math.isclose(numeric.real, 4.9809734905, abs_tol=1e-9)
    assert math.isclose(numeric.imag, 0.4357787137, abs_tol=1e-9)

    plotted = dispatch({"id": "complex", "operation": "visualize.complexPlane", "expression": expression,
                        "options": {"precision": 30}, "context": ["x=5"]})
    assert plotted["ok"] is True
    point = plotted["result"]["points"][0]
    assert math.isclose(point["real"], 4.9809734905, abs_tol=1e-9)
    assert math.isclose(point["imaginary"], 0.4357787137, abs_tol=1e-9)


def test_notebook_variables_functions_and_redefinitions_are_contextual():
    context = ["a=5", "b=3"]
    assert dispatch({"id": "sum", "operation": "symbolic.simplify", "expression": "a+b", "context": context})["result"]["exact"] == "8"
    fn = dispatch({"id": "function", "operation": "symbolic.simplify", "expression": "f(x)=sin(x)", "context": context})
    assert fn["ok"] is True
    assert dispatch({"id": "call", "operation": "symbolic.simplify", "expression": "f(pi/2)", "context": context + ["f(x)=sin(x)"]})["result"]["exact"] == "1"

    expression = "a+1"
    old = dispatch({"id": "old", "operation": "symbolic.simplify", "expression": expression, "context": ["a=5"]})
    changed = dispatch({"id": "changed", "operation": "symbolic.simplify", "expression": expression, "context": ["a=9"]})
    deleted = dispatch({"id": "deleted", "operation": "symbolic.simplify", "expression": expression, "context": []})
    assert [old["result"]["exact"], changed["result"]["exact"], deleted["result"]["exact"]] == ["6", "10", "a + 1"]


def test_invalid_prior_definition_does_not_silently_evaluate_as_free_variable():
    response = dispatch({"id": "bad-context", "operation": "symbolic.simplify", "expression": "x+1", "context": ["x="]})
    assert response["ok"] is False
    assert "previous notebook definition" in response["error"]["message"]


def test_multi_argument_functions_nesting_updates_deletion_and_errors():
    context = ["a=3", "f(x)=a*x^2", "g(x,y)=f(x)+y", "h(x,y)=g(x,y)+f(y)"]
    assert dispatch({"id": "f", "operation": "symbolic.simplify", "expression": "f(4)", "context": context})["result"]["exact"] == "48"
    assert dispatch({"id": "g", "operation": "symbolic.simplify", "expression": "g(4,2)", "context": context})["result"]["exact"] == "50"
    assert dispatch({"id": "h", "operation": "symbolic.simplify", "expression": "h(2,3)", "context": context})["result"]["exact"] == "42"
    changed = dispatch({"id": "changed", "operation": "symbolic.simplify", "expression": "f(4)", "context": ["a=5", *context[1:]]})
    assert changed["result"]["exact"] == "80"
    deleted = dispatch({"id": "deleted", "operation": "symbolic.simplify", "expression": "f(4)", "context": []})
    assert deleted["ok"] is False and "Undefined function" in deleted["error"]["message"]
    wrong_arity = dispatch({"id": "arity", "operation": "symbolic.simplify", "expression": "g(4)", "context": context})
    assert wrong_arity["ok"] is False and "expects 2 argument" in wrong_arity["error"]["message"]
    circular = dispatch({"id": "cycle", "operation": "symbolic.simplify", "expression": "q(x)=q(x)+1", "context": []})
    assert circular["ok"] is False and "Circular" in circular["error"]["message"]
    undefined = dispatch({"id": "unknown", "operation": "symbolic.simplify", "expression": "missing(1)", "context": []})
    assert undefined["ok"] is False and "Undefined function" in undefined["error"]["message"]


def test_function_identifiers_are_general_and_argument_grammar_is_bounded():
    context = ["velocity(t)=3*t+5", "response(alpha,beta)=alpha^2-beta^2", "combine(a,b,c)=a+2*b+3*c"]
    assert dispatch({"id": "velocity", "operation": "symbolic.simplify", "expression": "velocity(4)", "context": context})["result"]["exact"] == "17"
    assert dispatch({"id": "response", "operation": "symbolic.simplify", "expression": "response(5,2)", "context": context})["result"]["exact"] == "21"
    assert dispatch({"id": "combine", "operation": "symbolic.simplify", "expression": "combine(1,2,3)", "context": context})["result"]["exact"] == "14"
    assert dispatch({"id": "symbolic", "operation": "symbolic.simplify", "expression": "response(u,v)", "context": context})["result"]["exact"] == "u**2 - v**2"
    too_many = "many(" + ",".join(f"x{i}" for i in range(17)) + ")=1"
    result = dispatch({"id": "arg-limit", "operation": "symbolic.simplify", "expression": too_many})
    assert result["ok"] is False and "between 1 and 16" in result["error"]["message"]


def test_user_defined_functions_work_with_existing_visualization_pipeline():
    graph = dispatch({"id": "plot", "operation": "visualize.graph2d", "expression": "f(x)",
                      "options": {"xRange": [-3, 3], "samples": 41}, "context": ["f(x)=sin(x)"]})
    assert graph["ok"] is True
    assert graph["result"]["series"][0]["kind"] == "function"
    assert len(graph["result"]["series"][0]["points"]) == 41

    surface = dispatch({"id": "surface", "operation": "visualize.graph3d", "expression": "f(x,y)",
                        "options": {"resolution": 8}, "context": ["f(x,y)=x^2+y^2"]})
    assert surface["ok"] is True
    assert surface["result"]["kind"] == "surface3d"


def test_direct_2d_function_definitions_graph_with_dependencies_and_multiple_functions():
    graph = dispatch({
        "id": "direct-function-graph", "operation": "visualize.graph2d",
        "expression": "f(x)=a*x\ng(x)=x^2", "options": {"xRange": [-2, 2], "yRange": [-5, 5], "samples": 41},
        "context": ["a=3"],
    })
    assert graph["ok"] is True
    assert [series["kind"] for series in graph["result"]["series"]] == ["function", "function"]
    assert graph["result"]["series"][0]["points"][30][1] == pytest.approx(3)
    assert graph["result"]["series"][1]["points"][30][1] == pytest.approx(1)
    changed = dispatch({
        "id": "updated-function-graph", "operation": "visualize.graph2d",
        "expression": "f(x)=a*x", "options": {"xRange": [-2, 2], "yRange": [-5, 5], "samples": 41},
        "context": ["a=4"],
    })
    assert changed["ok"] is True
    assert changed["result"]["series"][0]["points"][30][1] == pytest.approx(4)


def test_arbitrary_function_names_and_two_argument_contours_work_in_2d():
    graph = dispatch({
        "id": "named-2d-functions", "operation": "visualize.graph2d",
        "expression": "velocity(t)=3*t+5\nlevel(u,v)=u^2+v^2-1",
        "options": {"xRange": [-2, 2], "yRange": [-10, 10], "samples": 41}, "context": [],
    })
    assert graph["ok"] is True
    assert graph["result"]["series"][0]["points"][30][1] == pytest.approx(8)
    assert graph["result"]["series"][1]["kind"] == "implicit"
    assert graph["result"]["series"][1]["values"][40][40] == pytest.approx(-1, abs=0.2)


def test_named_two_argument_function_definition_is_a_3d_surface():
    graph = dispatch({
        "id": "function-surface", "operation": "visualize.graph3d", "expression": "height(u,v)=u^2+v^2",
        "options": {"xRange": [-1, 1], "yRange": [-1, 1], "zRange": [0, 2], "resolution": 9}, "context": [],
    })
    assert graph["ok"] is True
    assert graph["result"]["kind"] == "surface3d"
    assert graph["result"]["z"][4][4] == pytest.approx(0)
