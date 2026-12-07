
from pathlib import Path
import re
import pandas as pd
from backend.agents.structured_data.schema_inspector import SchemaInspector
from backend.agents.structured_data.question_planner import QuestionPlanner
from backend.agents.structured_data.analysis_engine import AnalysisEngine
from backend.agents.structured_data.result_validator import ResultValidator
from backend.agents.structured_data.answer_formatter import AnswerFormatter

class StructuredDataAgent:
    """
    Generic CSV analytics engine.

    Supports dynamic column detection, numeric calculations,
    categorical analysis, filtering, grouping, correlations,
    missing-value analysis, and top-N queries.

    The public interface remains:
        answer(question, csv_path) -> dict
    """

    def __init__(self):
        self.supported_extensions = {".csv"}

        self.operation_words = {
            "average", "mean", "sum", "total", "maximum", "minimum",
            "max", "min", "highest", "lowest", "largest", "smallest",
            "median", "mode", "std", "standard", "deviation",
            "variance", "count", "number", "many", "percentage",
            "percent", "correlation", "top", "unique", "distinct",
            "missing", "null", "duplicate", "duplicates",
        }

        self.group_words = {
            "by", "per", "across", "between", "versus", "vs",
            "compare", "comparison", "group", "grouped",
        }

        self.response_agent = None
        self.schema_inspector = SchemaInspector()
        self.question_planner = QuestionPlanner()
        self.analysis_engine = AnalysisEngine()
        self.result_validator = ResultValidator()
        self.answer_formatter = AnswerFormatter()

    def set_response_agent(self, response_agent):
        """Inject the shared Gemini/Groq response provider."""
        self.response_agent = response_agent
        self.question_planner.set_response_agent(response_agent)
    # ---------------------------------------------------------
    # DATA LOADING AND NORMALIZATION
    # ---------------------------------------------------------

    def _load_csv(self, csv_path):
        path = Path(csv_path)

        if not path.exists():
            raise FileNotFoundError(f"CSV file not found: {path}")

        if path.suffix.lower() not in self.supported_extensions:
            raise ValueError("Only CSV files are supported.")

        if path.stat().st_size == 0:
            raise ValueError("The CSV file is empty.")

        df = pd.read_csv(path, low_memory=False)

        if df.empty and len(df.columns) == 0:
            raise ValueError("The CSV file contains no usable data.")

        df.columns = [
            str(column).strip()
            for column in df.columns
        ]

        if df.columns.duplicated().any():
            raise ValueError("The CSV contains duplicate column names.")

        return df

    @staticmethod
    def _normalize(value):
        value = str(value).lower().strip()
        value = re.sub(r"[_\-]+", " ", value)
        value = re.sub(r"[^a-z0-9\s]", " ", value)
        return re.sub(r"\s+", " ", value).strip()

    @staticmethod
    def _format_number(value):
        if pd.isna(value):
            return "N/A"

        value = float(value)

        if value.is_integer():
            return f"{int(value):,}"

        return f"{value:,.2f}"

    def _numeric_columns(self, df):
        """Identify columns containing usable numeric values."""
        result = []

        for column in df.columns:
            values = self._get_numeric_column(df, column)

            if values.notna().any():
                result.append(column)

        return result

    def _categorical_columns(self, df):
        """Identify columns suitable for category grouping."""
        result = []

        for column in df.columns:
            if column not in self._numeric_columns(df):
                result.append(column)

        return result

    def _get_numeric_column(self, df, column):
        """
        Convert numeric-looking values to numbers.

        Also supports values containing commas and currency symbols.
        """
        values = df[column]

        if pd.api.types.is_numeric_dtype(values):
            return pd.to_numeric(values, errors="coerce")

        cleaned = (
            values.astype("string")
            .str.replace(",", "", regex=False)
            .str.replace(r"[$₹€£%]", "", regex=True)
            .str.strip()
        )

        return pd.to_numeric(cleaned, errors="coerce")

    # ---------------------------------------------------------
    # COLUMN DETECTION
    # ---------------------------------------------------------

    def _find_column(self, question, df):
        """
        Find the most relevant column mentioned in a question.
        Exact normalized column names take priority.
        """
        normalized = self._normalize(question)

        matches = []

        for column in df.columns:
            name = self._normalize(column)

            if not name:
                continue

            pattern = rf"(?<!\w){re.escape(name)}(?!\w)"

            if re.search(pattern, normalized):
                matches.append(column)

        if matches:
            return max(
                matches,
                key=lambda col: len(self._normalize(col))
            )

        # Generic semantic hints for common column naming styles.
        hints = {
            "age": ["age", "ages", "old"],
            "gender": ["gender", "sex"],
            "salary": ["salary", "salaries", "income", "earnings"],
            "price": ["price", "cost", "amount", "revenue"],
            "date": ["date", "day", "month", "year"],
            "quantity": ["quantity", "qty", "units"],
            "rating": ["rating", "ratings", "score"],
            "marks": ["marks", "grades", "grade", "score"],
        }

        for column in df.columns:
            name = self._normalize(column)

            for canonical, alternatives in hints.items():
                if name == canonical or name in alternatives:
                    if any(
                        re.search(
                            rf"(?<!\w){re.escape(word)}(?!\w)",
                            normalized,
                        )
                        for word in [canonical] + alternatives
                    ):
                        return column

        return None

    def _mentioned_columns(self, question, df):
        normalized = self._normalize(question)
        matches = []

        for column in df.columns:
            name = self._normalize(column)

            if name and re.search(
                rf"(?<!\w){re.escape(name)}(?!\w)",
                normalized,
            ):
                matches.append(column)

        return matches

    def _get_metric_column(self, question, df):
        """
        Identify the numeric metric being analyzed.

        Prefer numeric columns explicitly mentioned in the question.
        Do not select a grouping column as the metric.
        """
        mentioned = self._mentioned_columns(question, df)
        numeric = set(self._numeric_columns(df))

        candidates = [
            column for column in mentioned
            if column in numeric
        ]

        if candidates:
            return max(
                candidates,
                key=lambda col: len(self._normalize(col))
            )

        # Semantic fallback for common metric words.
        normalized = self._normalize(question)

        metric_hints = {
            "age": ["age"],
            "salary": ["salary", "income", "earnings"],
            "price": ["price", "cost", "revenue", "amount"],
            "quantity": ["quantity", "qty", "units"],
            "rating": ["rating", "score"],
            "marks": ["marks", "grade", "grades"],
        }

        for column in df.columns:
            if column not in numeric:
                continue

            name = self._normalize(column)

            for canonical, alternatives in metric_hints.items():
                if name == canonical or name in alternatives:
                    if any(
                        re.search(
                            rf"(?<!\w){re.escape(word)}(?!\w)",
                            normalized,
                        )
                        for word in [canonical] + alternatives
                    ):
                        return column

        # If only one numeric column exists, it is a reasonable
        # default for a general numeric question.
        if len(numeric) == 1:
            return next(iter(numeric))

        return None

    # ---------------------------------------------------------
    # CATEGORY AND FILTER DETECTION
    # ---------------------------------------------------------

    def _find_category_values(self, question, df):
        """
        Detect category values explicitly mentioned in the question.
        Works with arbitrary categorical columns.
        """
        normalized = self._normalize(question)
        matches = []

        for column in self._categorical_columns(df):
            series = df[column].dropna().astype(str).str.strip()

            unique_values = series.unique()

            for value in unique_values:
                normalized_value = self._normalize(value)

                if len(normalized_value) < 2:
                    continue

                pattern = (
                    rf"(?<!\w){re.escape(normalized_value)}(?!\w)"
                )

                if re.search(pattern, normalized):
                    matches.append((column, value))

        # Remove duplicate matches.
        unique_matches = []
        seen = set()

        for column, value in matches:
            key = (column, str(value).casefold())

            if key not in seen:
                seen.add(key)
                unique_matches.append((column, value))

        return unique_matches

    def _get_group_columns(self, question, df, metric=None):
        """
        Detect grouping columns from explicit column names,
        category values, and age-group requests.
        """
        normalized = self._normalize(question)
        groups = []

        # A request for an age group should use the age column
        # as a grouping variable, not as the metric.
        if "age group" in normalized or "age groups" in normalized:
            for column in df.columns:
                name = self._normalize(column)

                if name in {"age", "ages"}:
                    groups.append("__age_group__")
                    break

        mentioned = self._mentioned_columns(question, df)

        for column in mentioned:
            if column == metric:
                continue

            if column not in self._numeric_columns(df):
                groups.append(column)

        category_matches = self._find_category_values(question, df)

        for column, _ in category_matches:
            if column != metric:
                groups.append(column)

        # If the question explicitly asks to group by a numeric
        # column, allow that column as a grouping variable.
        if re.search(r"\b(by|per|across|grouped by)\b", normalized):
            for column in mentioned:
                if column != metric and column not in groups:
                    groups.append(column)

        return list(dict.fromkeys(groups))

    def _apply_filters(self, question, df, exclude_columns=None):
        """
        Apply exact categorical filters mentioned in a question.

        Columns used for grouping can be excluded so comparisons
        such as 'average sales by region' remain grouped comparisons.
        """
        filtered = df.copy()
        exclude_columns = set(exclude_columns or [])

        matches = self._find_category_values(question, df)

        requested = {}

        for column, value in matches:
            if column in exclude_columns:
                continue

            requested.setdefault(column, set()).add(
                str(value).casefold()
            )

        for column, values in requested.items():
            normalized_values = (
                filtered[column]
                .astype("string")
                .str.strip()
                .str.casefold()
            )

            filtered = filtered[
                normalized_values.isin(values)
            ]

        return filtered

    # ---------------------------------------------------------
    # GROUPED ANALYSIS
    # ---------------------------------------------------------

    def _prepare_group_columns(self, df, group_columns):
        working = df.copy()

        if "__age_group__" in group_columns:
            age_column = next(
                (
                    column for column in working.columns
                    if self._normalize(column) in {"age", "ages"}
                ),
                None,
            )

            if age_column is None:
                raise ValueError(
                    "An age column is required for age-group analysis."
                )

            age = self._get_numeric_column(working, age_column)

            working["__age_group__"] = pd.cut(
                age,
                bins=[
                    float("-inf"), 19, 29, 39, 49, 59,
                    float("inf"),
                ],
                labels=[
                    "Under 20",
                    "20-29",
                    "30-39",
                    "40-49",
                    "50-59",
                    "60+",
                ],
            )

        return working

    def _grouped_average(self, df, metric, group_columns):
        working = self._prepare_group_columns(
            df,
            group_columns,
        )

        working[metric] = self._get_numeric_column(
            working,
            metric,
        )

        result = (
            working.groupby(
                group_columns,
                dropna=False,
                observed=True,
            )[metric]
            .mean()
            .reset_index(name="average")
            .sort_values(
                "average",
                ascending=False,
                na_position="last",
            )
        )

        return result

    def _grouped_count(self, df, group_columns):
        working = self._prepare_group_columns(
            df,
            group_columns,
        )

        return (
            working.groupby(
                group_columns,
                dropna=False,
                observed=True,
            )
            .size()
            .reset_index(name="count")
            .sort_values("count", ascending=False)
        )

    # ---------------------------------------------------------
    # RESPONSE FORMAT
    # ---------------------------------------------------------

    def _response(
        self,
        answer,
        operation,
        result,
        total_rows,
        total_columns,
        dataset,
        **extra,
    ):
        data = {
            "success": True,
            "answer": answer,
            "operation": operation,
            "result": result,
            "total_rows": total_rows,
            "total_columns": total_columns,
            "dataset": dataset,
        }

        data.update(extra)
        return data

    # ---------------------------------------------------------
    # MAIN ANALYTICS ENGINE
    # ---------------------------------------------------------

    
    def answer(self, question, csv_path):
        try:
            if not question or not str(question).strip():
                raise ValueError("Please provide a question.")

            # 1. Load the dataset.
            dataframe = self._load_csv(csv_path)

            total_rows = len(dataframe)
            total_columns = len(dataframe.columns)
            dataset = Path(csv_path).name

            # 2. Inspect the actual dataset schema.
            profile = self.schema_inspector.inspect(dataframe)
            schema = profile.to_dict()

            # 3. Generate a structured analysis plan.
            analysis_plan = self.question_planner.plan(
                str(question).strip(),
                schema,
            )

            plan = analysis_plan.to_dict()

            # 4. Handle clarification before execution.
            clarification = plan.get("clarification")

            if clarification:
                return self._response(
                    clarification,
                    "clarification",
                    {
                        "question": question,
                        "plan": plan,
                    },
                    total_rows,
                    total_columns,
                    dataset,
                    requires_clarification=True,
                )

            # 5. Validate the analysis plan.
            validation = self.result_validator.validate(
                dataframe,
                plan,
            )

            if not validation["valid"]:
                return self._response(
                    "I could not safely execute this analysis: "
                    + " ".join(validation["errors"]),
                    "validation_error",
                    {
                        "plan": plan,
                        "errors": validation["errors"],
                    },
                    total_rows,
                    total_columns,
                    dataset,
                    warnings=validation["warnings"],
                )

            # 6. Execute calculations locally.
            result = self.analysis_engine.execute(
                dataframe,
                plan,
            )

            # 7. Format the calculated result.
            formatted = self.answer_formatter.format(
                question=str(question).strip(),
                operation=plan["operation"],
                result=result,
                dataset_name=dataset,
                warnings=validation["warnings"],
            )

            # 8. Preserve the existing response contract.
            response = self._response(
                formatted["answer"],
                formatted["operation"],
                formatted["result"],
                total_rows,
                total_columns,
                dataset,
                warnings=formatted.get("warnings", []),
                plan=plan,
                planner_confidence=plan.get("confidence"),
            )

            response["success"] = formatted["success"]

            return response

        except Exception as exc:
            return {
                "success": False,
                "answer": f"CSV analysis failed: {str(exc)}",
                "error": str(exc),
            }

structured_data_agent = StructuredDataAgent()
