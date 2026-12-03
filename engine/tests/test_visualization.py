import pytest
import sympy as sp

from mathforge_engine.expressions import ExpressionError, parse_expression
from mathforge_engine.protocol import dispatch
from mathforge_engine.visualization import visualize


def test_graphs_are_explicitly_marked_as_numerical_and_multiple_functions_are_sampled():
    result = visualize("visualize.graph2d", "y=x^2\nsin(x)", {"xRange": [-3, 3], "yRange": [-2, 9], "samples": 121})
    assert result["approximate"] is True
    assert len(result["series"]) == 2
    assert result["series"][0]["points"][60] == [0.0, 0.0]


def test_implicit_2d_equations_produce_grid_values_for_contouring():
    result = visualize("visualize.graph2d", "x^2+y^2=4", {"samples": 121})
    implicit = result["series"][0]
    assert implicit["kind"] == "implicit"
    assert len(implicit["values"]) >= 80
    center = len(implicit["values"]) // 2
    assert implicit["values"][center][center] == pytest.approx(-4, abs=0.1)


def test_sampling_breaks_discontinuities_and_contains_numerical_overflow():
    reciprocal = visualize("visualize.graph2d", "1/x", {"samples": 401})
    y_values = [point[1] for point in reciprocal["series"][0]["points"]]
    assert y_values[199] is None or y_values[200] is None or y_values[201] is None
    overflow = visualize("visualize.graph2d", "exp(1000*x)", {"xRange": [0, 2], "yRange": [-10, 10], "samples": 81})
    assert any(point[1] is None for point in overflow["series"][0]["points"])


def test_factorial_function_graph_samples_discrete_nonnegative_integer_points():
    result = visualize("visualize.graph2d", "f(x)=factorial(x)",
                       {"xRange": [0, 10], "yRange": [-10, 10], "samples": 401})
    series = result["series"][0]
    assert series["kind"] == "discrete"
    assert series["points"] == [[float(x), float(value)] for x, value in enumerate(
        [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800])]


def test_factorial_graph_skips_negative_and_fractional_x_inputs():
    mixed = visualize("visualize.graph2d", "factorial(x)",
                      {"xRange": [-3, 3.5], "yRange": [-10, 10], "samples": 401})
    assert [point[0] for point in mixed["series"][0]["points"]] == [0, 1, 2, 3]
    negative_only = visualize("visualize.graph2d", "factorial(x)",
                              {"xRange": [-4.5, -0.5], "yRange": [-10, 10], "samples": 401})
    assert negative_only["series"][0]["kind"] == "discrete"
    assert negative_only["series"][0]["points"] == []
    fractional_bounds = visualize("visualize.graph2d", "factorial(x)",
                                  {"xRange": [0.5, 3.5], "yRange": [-10, 10], "samples": 401})
    assert [point[0] for point in fractional_bounds["series"][0]["points"]] == [1, 2, 3]


def test_factorial_graph_dispatch_does_not_route_float_samples_to_factorial():
    response = dispatch({"id": "factorial-graph", "operation": "visualize.graph2d",
                         "expression": "f(x)=factorial(x)", "options": {"xRange": [0, 10], "yRange": [-10, 10], "samples": 401}})
    assert response["ok"] is True, response
    series = response["result"]["series"][0]
    assert series["kind"] == "discrete"
    assert series["points"][-1] == [10.0, 3628800.0]


def test_sums_with_graph_variable_as_upper_bound_are_discrete_integer_plots():
    linear = visualize("visualize.graph2d", "sum(n,n,0,x)",
                       {"xRange": [-3, 3], "yRange": [-10, 20], "samples": 41})["series"][0]
    assert linear["kind"] == "discrete"
    assert linear["points"] == [[-3.0, -6.0], [-2.0, -3.0], [-1.0, -1.0], [0.0, 0.0], [1.0, 1.0], [2.0, 3.0], [3.0, 6.0]]
    squares = visualize("visualize.graph2d", "sum(n^2,n,1,x)",
                        {"xRange": [0, 4], "yRange": [-1, 35], "samples": 41})["series"][0]
    assert squares["kind"] == "discrete"
    assert squares["points"] == [[0.0, 1.0], [1.0, 1.0], [2.0, 5.0], [3.0, 14.0], [4.0, 30.0]]


def test_sums_with_graph_variable_as_lower_bound_support_negative_inputs():
    result = visualize("visualize.graph2d", "sum(n,n,x,0)",
                       {"xRange": [-2, 2], "yRange": [-5, 5], "samples": 41})["series"][0]
    assert result["kind"] == "discrete"
    assert result["points"] == [[-2.0, -3.0], [-1.0, -1.0], [0.0, 0.0], [1.0, 1.0], [2.0, 3.0]]


def test_oriented_graph_bound_sums_keep_negative_samples_and_match_direct_evaluation():
    linear = visualize("visualize.graph2d", "f(x)=sum(n,n,0,x)",
                       {"xRange": [-3, 3], "yRange": [-10, 10], "samples": 41})["series"][0]
    assert linear["kind"] == "discrete"
    assert linear["points"] == [[-3.0, -6.0], [-2.0, -3.0], [-1.0, -1.0], [0.0, 0.0], [1.0, 1.0], [2.0, 3.0], [3.0, 6.0]]

    for x, expected in [(-3, -6), (-2, -3), (-1, -1), (0, 0), (1, 1), (2, 3), (3, 6)]:
        assert parse_expression("sum(n,n,0,x)", {"x": sp.Integer(x)}) == expected

    one_to_x = visualize("visualize.graph2d", "sum(n,n,1,x)",
                         {"xRange": [-2, 3], "yRange": [-10, 10], "samples": 41})["series"][0]
    assert one_to_x["points"] == [[-2.0, -2.0], [-1.0, 0.0], [0.0, 1.0], [1.0, 1.0], [2.0, 3.0], [3.0, 6.0]]
    squares = visualize("visualize.graph2d", "sum(n^2,n,0,x)",
                        {"xRange": [-3, 3], "yRange": [-1, 20], "samples": 41})["series"][0]
    assert squares["points"] == [[-3.0, 14.0], [-2.0, 5.0], [-1.0, 1.0], [0.0, 0.0], [1.0, 1.0], [2.0, 5.0], [3.0, 14.0]]


def test_only_sum_bounds_constrain_the_graph_to_integer_inputs():
    fixed = visualize("visualize.graph2d", "sum(n,n,1,3)",
                      {"xRange": [-2, 2], "yRange": [-10, 10], "samples": 41})["series"][0]
    assert fixed["kind"] == "function"
    assert len(fixed["points"]) == 41
    assert all(point[1] == 6.0 for point in fixed["points"])
    body_variable = visualize("visualize.graph2d", "sum(n*x,n,1,3)",
                              {"xRange": [-2, 2], "yRange": [-20, 20], "samples": 41})["series"][0]
    assert body_variable["kind"] == "function"
    assert len(body_variable["points"]) == 41
    assert body_variable["points"][20] == [0.0, 0.0]
    fixed_bound_function = visualize("visualize.graph2d", "f(t)=sum(n,n,1,3)*t",
                                     {"xRange": [-2, 2], "yRange": [-20, 20], "samples": 41})["series"][0]
    assert fixed_bound_function["kind"] == "function"


def test_nested_symbolic_and_function_defined_sums_are_discrete():
    nested = visualize("visualize.graph2d", "sum(sum(k,k,1,n),n,0,x)",
                       {"xRange": [-1, 3], "yRange": [-5, 20], "samples": 41})["series"][0]
    assert nested["kind"] == "discrete"
    assert nested["points"] == [[-1.0, 1.0], [0.0, 1.0], [1.0, 2.0], [2.0, 5.0], [3.0, 11.0]]
    symbolic = visualize("visualize.graph2d", "sum(a*n,n,0,x)",
                         {"xRange": [0, 3], "yRange": [0, 20], "samples": 41}, ["a=2"])["series"][0]
    assert symbolic["kind"] == "discrete"
    assert symbolic["points"] == [[0.0, 0.0], [1.0, 2.0], [2.0, 6.0], [3.0, 12.0]]
    direct = visualize("visualize.graph2d", "f(t)=sum(n,n,0,t)",
                       {"xRange": [0, 3], "yRange": [0, 10], "samples": 41})["series"][0]
    assert direct["kind"] == "discrete"
    contextual = visualize("visualize.graph2d", "f(x)",
                           {"xRange": [0, 3], "yRange": [0, 10], "samples": 41}, ["f(t)=sum(n,n,0,t)"])["series"][0]
    assert contextual["kind"] == "discrete"
    assert contextual["points"] == [[0.0, 0.0], [1.0, 1.0], [2.0, 3.0], [3.0, 6.0]]
    multiple = visualize("visualize.graph2d", "sum(n,n,0,x)+sum(k^2,k,1,x)",
                         {"xRange": [0, 3], "yRange": [-1, 20], "samples": 41})["series"][0]
    assert multiple["kind"] == "discrete"
    assert multiple["points"] == [[0.0, 1.0], [1.0, 2.0], [2.0, 8.0], [3.0, 20.0]]


def test_discrete_sum_viewport_changes_keep_integer_boundaries_and_cap_work():
    left = visualize("visualize.graph2d", "sum(n,n,0,x)",
                     {"xRange": [-1.2, 2.2], "yRange": [-10, 10], "samples": 40})["series"][0]
    right = visualize("visualize.graph2d", "sum(n,n,0,x)",
                      {"xRange": [1.2, 4.8], "yRange": [-10, 20], "samples": 40})["series"][0]
    assert [point[0] for point in left["points"]] == [-1.0, 0.0, 1.0, 2.0]
    assert [point[0] for point in right["points"]] == [2.0, 3.0, 4.0]
    wide = visualize("visualize.graph2d", "sum(n,n,0,x)",
                     {"xRange": [0, 1_000_000], "yRange": [-1, 1_000_000], "samples": 40})["series"][0]
    assert wide["kind"] == "discrete"
    assert len(wide["points"]) <= 41
    assert wide["points"][0][0] == 0.0
    assert wide["points"][-1][0] == 1_000_000.0


def test_invalid_or_nonfinite_discrete_sum_samples_are_gaps_not_graph_failures():
    result = visualize("visualize.graph2d", "sum(1/(n-x),n,0,x)",
                       {"xRange": [-1, 3], "yRange": [-10, 10], "samples": 41})["series"][0]
    assert result["kind"] == "discrete"
    assert result["points"][0] == [-1.0, None]
    assert all(point[1] is None for point in result["points"])


def test_complex_values_keep_exact_labels_and_equations_show_all_roots():
    point = visualize("visualize.complexPlane", "1+2*i", {})
    assert point["points"][0]["exact"] == "1 + 2*I"
    assert (point["points"][0]["real"], point["points"][0]["imaginary"]) == (1, 2)
    roots = visualize("visualize.complexPlane", "x^2+1=0", {})
    assert len(roots["points"]) == 2
    assert {root["exact"] for root in roots["points"]} == {"-I", "I"}
    assert all(root["visible"] for root in roots["points"])
    assert roots["solutionSetComplete"] is True
    periodic = visualize("visualize.complexPlane", "sin(x)=0", {})
    assert periodic["solutionSetComplete"] is False
    assert "may be only partially represented" in periodic["warning"]


def test_graph3d_supports_scalar_and_complete_implicit_surface_samples():
    surface = visualize("visualize.graph3d", "z=x^2+y^2", {"resolution": 10})
    assert surface["kind"] == "surface3d"
    assert len(surface["z"]) == 10
    implicit = visualize("visualize.graph3d", "x^2+y^2+z^2=9", {"resolution": 10})
    assert implicit["kind"] == "implicit3d"
    assert len(implicit["values"]) == 10
    assert implicit["values"][5][5][5] < 0


def test_vector_parser_distinguishes_basis_vectors_from_complex_i():
    vector = visualize("visualize.graph3d", "3*i+2*j-k", {})
    assert vector["kind"] == "vector3d"
    assert vector["vectors"] == [[3.0, 2.0, -1.0]]
    assert vector["exactVectors"] == [["3", "2", "-1"]]
    assert str(parse_expression("1+2*i")) == "1 + 2*I"


def test_matrix_backed_vectors_use_notebook_variables_in_3d_view():
    result = visualize("visualize.graph3d", "v", {"resolution": 8}, ["x=2", "v=[x,2x,3]"])
    assert result["kind"] == "vector3d"
    assert result["vectors"] == [[2.0, 4.0, 3.0]]
    assert result["exactVectors"] == [["2", "4", "3"]]


def test_vector_field_and_parametric_curve_have_distinct_outputs():
    field = visualize("visualize.graph3d", "F(x,y,z)=x*i+y*j+z*k", {"resolution": 12})
    curve = visualize("visualize.graph3d", "r(t)=cos(t)*i+sin(t)*j+t*k", {"resolution": 12, "parameterRange": [0, 3.14]})
    assert field["kind"] == "field3d"
    assert 1 < len(field["vectors"]) <= 512
    assert field["vectors"][0][3:] == field["vectors"][0][:3]
    assert curve["kind"] == "curve3d"
    assert len(curve["curve"]) == 96


def test_ambiguous_vector_operations_are_rejected():
    with pytest.raises(ExpressionError, match="Multiplying two vector expressions"):
        visualize("visualize.graph3d", "i*j", {})


def test_visualization_rejects_unsafe_syntax_and_unstable_option_ranges():
    with pytest.raises(ExpressionError):
        visualize("visualize.graph2d", "__import__('os').system('whoami')", {})
    with pytest.raises(ExpressionError):
        visualize("visualize.graph2d", "x", {"xRange": [4, 4]})
    with pytest.raises(ExpressionError):
        visualize("visualize.graph3d", "x+y", {"resolution": 100})


def test_ordinary_symbolic_calculation_supports_complex_unit_exactly():
    assert str(parse_expression("1+2*i")) == "1 + 2*I"


def test_visualization_protocol_dispatches_supported_operations():
    response = dispatch({"id": "graph", "operation": "visualize.graph2d", "expression": "x^2", "options": {"samples": 50}})
    assert response["ok"] is True
    assert response["result"]["kind"] == "graph2d"
    assert response["result"]["approximate"] is True


def test_complex_points_near_infinity_are_rejected_instead_of_drawn():
    with pytest.raises(ExpressionError):
        visualize("visualize.complexPlane", "1/0", {})
