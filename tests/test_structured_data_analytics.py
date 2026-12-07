import pandas as pd

from backend.agents.structured_data.schema_inspector import SchemaInspector
from backend.agents.structured_data.question_planner import QuestionPlanner
from backend.agents.structured_data.analysis_engine import AnalysisEngine


def build_dataset():
    return pd.DataFrame({
        "age": [20, 22, 25, 28, 32, 36, 40, 45, 50, 55],
        "charges": [
            2000, 2500, 3000, 4000, 5000,
            6000, 8000, 10000, 12000, 15000,
        ],
        "smoker": [
            "no", "no", "no", "yes", "no",
            "yes", "no", "yes", "yes", "yes",
        ],
        "region": [
            "southwest", "southwest",
            "northwest", "northwest",
            "southeast", "southeast",
            "northeast", "northeast",
            "southwest", "southeast",
        ],
    })


def build_planner(dataframe):
    inspector = SchemaInspector()
    profile = inspector.inspect(dataframe).to_dict()
    return QuestionPlanner(), profile


def test_numeric_age_grouping():
    dataframe = build_dataset()
    planner, profile = build_planner(dataframe)

    plan = planner.plan(
        "Which age groups have the highest average charges?",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.columns == ["charges"]
    assert plan.group_by == ["age"]
    assert plan.parameters["numeric_grouping"] is True
    assert plan.parameters["bins"] == 5
    assert plan.parameters["rank_groups"] is True
    assert plan.parameters["direction"] == "desc"

    result = AnalysisEngine().execute(
        dataframe,
        plan.to_dict(),
    )

    assert result["ranked"] is True
    assert len(result["rows"]) == 5


def test_categorical_grouping():
    dataframe = build_dataset()
    planner, profile = build_planner(dataframe)

    plan = planner.plan(
        "What is the average of charges for each smoker?",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.columns == ["charges"]
    assert plan.group_by == ["smoker"]
    assert "numeric_grouping" not in plan.parameters

    result = AnalysisEngine().execute(
        dataframe,
        plan.to_dict(),
    )

    assert len(result["rows"]) == 2
    assert result["aggregation"] == "mean"


def test_top_n_group_ranking():
    dataframe = build_dataset()
    planner, profile = build_planner(dataframe)

    plan = planner.plan(
        "Show the top 3 regions by average charges",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["region"]
    assert plan.columns == ["charges"]
    assert plan.parameters["direction"] == "desc"
    assert plan.parameters["limit"] == 3

    result = AnalysisEngine().execute(
        dataframe,
        plan.to_dict(),
    )

    assert len(result["rows"]) == 3
    assert result["ranked"] is True

    values = [
        row["charges_mean"]
        for row in result["rows"]
    ]

    assert values == sorted(values, reverse=True)


def test_bottom_n_group_ranking():
    dataframe = build_dataset()
    planner, profile = build_planner(dataframe)

    plan = planner.plan(
        "Show the bottom 2 regions by average charges",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["region"]
    assert plan.parameters["direction"] == "asc"
    assert plan.parameters["limit"] == 2

    result = AnalysisEngine().execute(
        dataframe,
        plan.to_dict(),
    )

    assert len(result["rows"]) == 2

    values = [
        row["charges_mean"]
        for row in result["rows"]
    ]

    assert values == sorted(values)

def build_employee_dataset():
    return pd.DataFrame({
        "department": [
            "Engineering", "Engineering",
            "Sales", "Sales",
            "HR", "HR",
            "Marketing", "Marketing",
        ],
        "salary": [
            80000, 90000,
            50000, 60000,
            45000, 55000,
            65000, 75000,
        ],
        "experience_years": [
            3, 5, 2, 4, 1, 6, 3, 7,
        ],
        "rating": [
            4, 5, 3, 4, 4, 5, 3, 4,
        ],
    })


def test_employee_salary_grouping():
    dataframe = build_employee_dataset()
    planner, profile = build_planner(dataframe)

    plan = planner.plan(
        "What is the average salary per department?",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.columns == ["salary"]
    assert plan.group_by == ["department"]
    assert plan.parameters["aggregation"] == "mean"

    result = AnalysisEngine().execute(
        dataframe,
        plan.to_dict(),
    )

    assert len(result["rows"]) == 4
    assert result["aggregation"] == "mean"

def test_employee_maximum_salary_by_department():
    dataframe = build_employee_dataset()
    planner, profile = build_planner(dataframe)

    plan = planner.plan(
        "Find the highest salary in each department",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.columns == ["salary"]
    assert plan.group_by == ["department"]
    assert plan.parameters["aggregation"] == "max"

    result = AnalysisEngine().execute(
        dataframe,
        plan.to_dict(),
    )

    assert len(result["rows"]) == 4
    assert result["aggregation"] == "max"
def test_highest_average_salary_by_department():
    dataframe = build_employee_dataset()
    planner, profile = build_planner(dataframe)

    plan = planner.plan(
        "Which department has the highest average salary?",
        profile,
    )
    print("PLAN DATA:", plan.__dict__)
    print("GROUP COLUMNS:", plan.group_by)
    print("PARAMETERS:", plan.parameters)

    assert plan.operation == "group_analysis"
    assert plan.columns == ["salary"]
    assert plan.group_by == ["department"]
    assert plan.parameters["aggregation"] == "mean"
    assert plan.parameters["rank_groups"] is True
    assert plan.parameters["direction"] == "desc"

    result = AnalysisEngine().execute(
        dataframe,
        {
            "operation": plan.operation,
            "columns": plan.columns,
            "group_by": plan.group_by,
            "parameters": plan.parameters,
        },
    )

    assert result["ranked"] is True
    assert result["rows"][0]["department"] == "Engineering"

def test_employee_average_salary_accuracy():
    dataframe = build_employee_dataset()
    planner, profile = build_planner(dataframe)

    plan = planner.plan(
        "What is the average salary per department?",
        profile,
    )

    result = AnalysisEngine().execute(
        dataframe,
        plan.to_dict(),
    )

    actual = {
        row["department"]: row["salary_mean"]
        for row in result["rows"]
    }

    expected = {
        "Engineering": 85000,
        "Sales": 55000,
        "HR": 50000,
        "Marketing": 70000,
    }

    assert actual == expected

def test_employee_total_salary_accuracy():
    dataframe = build_employee_dataset()
    planner, profile = build_planner(dataframe)

    plan = planner.plan(
        "What is the total salary for every department?",
        profile,
    )

    result = AnalysisEngine().execute(
        dataframe,
        plan.to_dict(),
    )

    actual = {
        row["department"]: row["salary_sum"]
        for row in result["rows"]
    }

    expected = {
        "Engineering": 170000,
        "Sales": 110000,
        "HR": 100000,
        "Marketing": 140000,
    }

    assert actual == expected

def test_employee_maximum_salary_accuracy():
    dataframe = build_employee_dataset()
    planner, profile = build_planner(dataframe)

    plan = planner.plan(
        "Find the highest salary in each department",
        profile,
    )

    result = AnalysisEngine().execute(
        dataframe,
        plan.to_dict(),
    )

    actual = {
        row["department"]: row["salary_max"]
        for row in result["rows"]
    }

    expected = {
        "Engineering": 90000,
        "Sales": 60000,
        "HR": 55000,
        "Marketing": 75000,
    }

    assert actual == expected

def test_employee_minimum_salary_accuracy():
    dataframe = build_employee_dataset()
    planner, profile = build_planner(dataframe)

    plan = planner.plan(
        "Find the lowest salary in each department",
        profile,
    )

    result = AnalysisEngine().execute(
        dataframe,
        plan.to_dict(),
    )

    actual = {
        row["department"]: row["salary_min"]
        for row in result["rows"]
    }

    expected = {
        "Engineering": 80000,
        "Sales": 50000,
        "HR": 45000,
        "Marketing": 65000,
    }

    assert actual == expected

def test_employee_median_salary_accuracy():
    dataframe = build_employee_dataset()
    planner, profile = build_planner(dataframe)

    plan = planner.plan(
        "Find the median salary for each department",
        profile,
    )

    result = AnalysisEngine().execute(
        dataframe,
        plan.to_dict(),
    )

    actual = {
        row["department"]: row["salary_median"]
        for row in result["rows"]
    }

    expected = {
        "Engineering": 85000,
        "Sales": 55000,
        "HR": 50000,
        "Marketing": 70000,
    }

    assert actual == expected

def test_highest_average_salary_department_accuracy():
    dataframe = build_employee_dataset()
    planner, profile = build_planner(dataframe)

    plan = planner.plan(
        "Which department has the highest average salary?",
        profile,
    )

    result = AnalysisEngine().execute(
        dataframe,
        plan.to_dict(),
    )

    assert result["ranked"] is True
    assert result["rows"][0]["department"] == "Engineering"
    assert result["rows"][0]["salary_mean"] == 85000