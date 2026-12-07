
import pandas as pd

from backend.agents.structured_data.schema_inspector import SchemaInspector
from backend.agents.structured_data.question_planner import QuestionPlanner


def build_dataset():
    return pd.DataFrame({
        "department": [
            "Engineering", "Engineering",
            "Sales", "Sales",
            "HR", "HR",
            "Marketing", "Marketing",
        ],
        "salary": [
            80000, 90000, 50000, 60000,
            45000, 55000, 65000, 75000,
        ],
        "experience_years": [3, 5, 2, 4, 1, 6, 3, 7],
        "rating": [4, 5, 3, 4, 4, 5, 3, 4],
    })


def build_planner():
    dataframe = build_dataset()
    profile = SchemaInspector().inspect(dataframe).to_dict()

    return QuestionPlanner(), profile


def test_highest_average_salary_department():
    planner, profile = build_planner()
    plan = planner.plan(
        "Which department has the highest average salary?",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["department"]
    assert plan.parameters["aggregation"] == "mean"
    assert plan.parameters["rank_groups"] is True


def test_average_rating_per_department():
    planner, profile = build_planner()
    plan = planner.plan(
        "Compare the average rating across departments",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["department"]
    assert plan.columns == ["rating"]
    assert plan.parameters["aggregation"] == "mean"


def test_total_salary_by_department():
    planner, profile = build_planner()
    plan = planner.plan(
        "What is the total salary for every department?",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["department"]
    assert plan.columns == ["salary"]
    assert plan.parameters["aggregation"] == "sum"


def test_lowest_experience_department():
    planner, profile = build_planner()
    plan = planner.plan(
        "Which department has the lowest average experience years?",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["department"]
    assert plan.parameters["aggregation"] == "mean"
    assert plan.parameters["rank_groups"] is True
    assert plan.parameters["direction"] == "asc"


def test_top_departments_by_rating():
    planner, profile = build_planner()
    plan = planner.plan(
        "Show the top 2 departments by average rating",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["department"]
    assert plan.parameters["aggregation"] == "mean"
    assert plan.parameters["limit"] == 2
    assert plan.parameters["rank_groups"] is True


def test_average_experience_for_each_department():
    planner, profile = build_planner()
    plan = planner.plan(
        "Break down experience years department-wise",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["department"]

def build_store_planner():
    dataframe = pd.DataFrame({
        "product_category": [
            "Electronics", "Electronics",
            "Clothing", "Clothing",
            "Books", "Books",
            "Furniture", "Furniture",
        ],
        "revenue": [
            12000, 15000, 5000, 7000,
            3000, 4000, 9000, 11000,
        ],
        "units_sold": [20, 25, 30, 35, 40, 45, 10, 15],
        "customer_rating": [4.2, 4.5, 3.8, 4.0, 4.6, 4.8, 4.1, 4.3],
    })

    profile = SchemaInspector().inspect(dataframe).to_dict()

    return QuestionPlanner(), profile

def test_highest_revenue_product_category():
    planner, profile = build_store_planner()

    plan = planner.plan(
        "Which product category has the highest average revenue?",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["product_category"]
    assert plan.columns == ["revenue"]
    assert plan.parameters["aggregation"] == "mean"
    assert plan.parameters["rank_groups"] is True


def test_total_units_sold_per_category():
    planner, profile = build_store_planner()

    plan = planner.plan(
        "Calculate total units sold for each product category",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["product_category"]
    assert plan.columns == ["units_sold"]
    assert plan.parameters["aggregation"] == "sum"


def test_average_customer_rating_by_category():
    planner, profile = build_store_planner()

    plan = planner.plan(
        "Compare average customer rating by product category",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["product_category"]
    assert plan.columns == ["customer_rating"]
    assert plan.parameters["aggregation"] == "mean"

def build_student_planner():
    dataframe = pd.DataFrame({
        "course": [
            "Computer Science", "Computer Science",
            "Mathematics", "Mathematics",
            "Physics", "Physics",
            "Chemistry", "Chemistry",
        ],
        "student_score": [88, 92, 75, 85, 78, 82, 90, 94],
        "study_hours": [5, 7, 3, 6, 4, 5, 6, 8],
        "attendance_rate": [90, 95, 80, 85, 82, 88, 92, 96],
    })

    profile = SchemaInspector().inspect(dataframe).to_dict()

    return QuestionPlanner(), profile

def test_average_student_score_by_course():
    planner, profile = build_student_planner()

    plan = planner.plan(
        "What is the average student score in each course?",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["course"]
    assert plan.columns == ["student_score"]
    assert plan.parameters["aggregation"] == "mean"


def test_total_study_hours_per_course():
    planner, profile = build_student_planner()

    plan = planner.plan(
        "Show the total study hours for every course",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["course"]
    assert plan.columns == ["study_hours"]
    assert plan.parameters["aggregation"] == "sum"


def test_highest_attendance_course():
    planner, profile = build_student_planner()

    plan = planner.plan(
        "Which course has the highest average attendance rate?",
        profile,
    )

    assert plan.operation == "group_analysis"
    assert plan.group_by == ["course"]
    assert plan.columns == ["attendance_rate"]
    assert plan.parameters["aggregation"] == "mean"
    assert plan.parameters["rank_groups"] is True

def test_dataset_overview():
    planner, profile = build_planner()

    plan = planner.plan(
        "Give me an overview of the dataset",
        profile,
    )

    assert plan.operation == "overview"

def test_average_salary():
    planner, profile = build_planner()

    plan = planner.plan(
        "What is the average salary?",
        profile,
    )

    assert plan.operation == "mean"
    assert plan.columns == ["salary"]
def test_median_salary():
    planner, profile = build_planner()

    plan = planner.plan(
        "Find the median salary",
        profile,
    )

    assert plan.operation == "median"
    assert plan.columns == ["salary"]

def test_salary_experience_correlation():
    planner, profile = build_planner()

    plan = planner.plan(
        "Is there a correlation between salary and experience years?",
        profile,
    )

    assert plan.operation == "correlation"
    assert set(plan.columns) == {"salary", "experience_years"}

def test_missing_values_detection():
    planner, profile = build_planner()

    plan = planner.plan(
        "Show missing values in the dataset",
        profile,
    )

    assert plan.operation == "missing_values"

def test_duplicate_rows_detection():
    planner, profile = build_planner()

    plan = planner.plan(
        "Find duplicate rows in the dataset",
        profile,
    )

    assert plan.operation == "duplicates"