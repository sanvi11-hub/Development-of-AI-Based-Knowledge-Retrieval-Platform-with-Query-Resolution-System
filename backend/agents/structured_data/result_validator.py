
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd


class ResultValidator:
    """Validate analysis plans, column compatibility and data sufficiency."""

    MIN_SAMPLE_SIZE = 3
    MAX_GROUPS = 100
    MAX_FILTERS = 20

    NUMERIC_OPERATIONS = {
        "mean",
        "median",
        "sum",
        "minimum",
        "maximum",
        "standard_deviation",
        "variance",
        "percentile",
        "top_n",
        "bottom_n",
    }

    SUPPORTED_OPERATIONS = {
        "overview",
        "missing_values",
        "duplicates",
        "column_list",
        "row_count",
        "unique",
        "correlation",
        "group_analysis",
        "mean",
        "median",
        "sum",
        "minimum",
        "maximum",
        "standard_deviation",
        "variance",
        "count",
        "percentage",
        "distribution",
        "top_n",
        "bottom_n",
        "percentile",
    }

    def validate(
        self,
        dataframe: pd.DataFrame,
        plan: dict[str, Any],
    ) -> dict[str, Any]:
        errors: list[str] = []
        warnings: list[str] = []

        if not isinstance(dataframe, pd.DataFrame):
            return self._invalid("Expected a pandas DataFrame.")

        if not isinstance(plan, dict):
            return self._invalid("The analysis plan must be a dictionary.")

        operation = plan.get("operation")
        columns = plan.get("columns", [])
        group_by = plan.get("group_by", [])
        parameters = plan.get("parameters", {})
        filters = plan.get("filters", [])

        if not isinstance(operation, str) or not operation:
            errors.append("The analysis operation is missing.")
        elif operation not in self.SUPPORTED_OPERATIONS:
            errors.append(
                f"Unsupported analysis operation: '{operation}'."
            )

        if not isinstance(columns, list):
            errors.append("The selected columns must be a list.")
            columns = []

        if not isinstance(group_by, list):
            errors.append("Grouping columns must be a list.")
            group_by = []

        if not isinstance(parameters, dict):
            errors.append("Analysis parameters must be a dictionary.")
            parameters = {}

        errors.extend(
            self._validate_filters(dataframe, filters)
        )

        selected_columns = columns + group_by

        invalid_names = [
            name for name in selected_columns
            if not isinstance(name, str)
        ]

        if invalid_names:
            errors.append("Column names must be strings.")

        selected_columns = [
            name for name in selected_columns
            if isinstance(name, str)
        ]

        missing_columns = sorted(
            set(selected_columns) - set(dataframe.columns)
        )

        if missing_columns:
            errors.append(
                "Unknown column(s): "
                + ", ".join(missing_columns)
            )

        if errors:
            return self._result(False, errors, warnings)

        if dataframe.empty and operation not in {
            "column_list",
            "row_count",
            "missing_values",
            "duplicates",
            "overview",
        }:
            errors.append("The dataset contains no rows.")

        if operation in self.NUMERIC_OPERATIONS:
            self._validate_numeric_columns(
                dataframe,
                columns,
                errors,
            )

        if operation == "correlation":
            self._validate_correlation(
                dataframe,
                columns,
                parameters,
                errors,
                warnings,
            )

        if operation == "group_analysis":
            self._validate_grouping(
                dataframe,
                columns,
                group_by,
                errors,
                warnings,
            )

        if operation in {"percentage", "distribution"}:
            if len(columns) != 1:
                errors.append(
                    f"{operation.capitalize()} analysis requires "
                    "exactly one column."
                )

        if operation == "unique" and not columns:
            errors.append(
                "Please specify the column whose unique values "
                "you want to inspect."
            )

        if operation in {"top_n", "bottom_n"}:
            limit = parameters.get("limit", 5)

            if (
                isinstance(limit, bool)
                or not isinstance(limit, (int, float))
                or not np.isfinite(limit)
                or not 1 <= limit <= 100
            ):
                errors.append(
                    "The ranking limit must be between 1 and 100."
                )

        if operation == "percentile":
            percentile = parameters.get("percentile", 50)

            if (
                isinstance(percentile, bool)
                or not isinstance(percentile, (int, float))
                or not np.isfinite(percentile)
            ):
                errors.append("Percentile must be numeric.")
            elif not 0 <= percentile <= 100:
                errors.append(
                    "Percentile must be between 0 and 100."
                )

        if not errors and len(dataframe) < self.MIN_SAMPLE_SIZE:
            if operation in {
                "correlation",
                "mean",
                "median",
                "standard_deviation",
                "variance",
                "percentile",
            }:
                warnings.append(
                    "The dataset has fewer than three rows. "
                    "Interpret statistical results cautiously."
                )

        return self._result(
            valid=not errors,
            errors=errors,
            warnings=warnings,
        )

    def _validate_numeric_columns(
        self,
        dataframe: pd.DataFrame,
        columns: list[str],
        errors: list[str],
    ) -> None:
        if not columns:
            numeric_columns = [
                column
                for column in dataframe.columns
                if self._numeric_values(dataframe[column]).notna().any()
            ]

            if not numeric_columns:
                errors.append(
                    "No usable numeric columns were found."
                )

            return

        for column in columns:
            values = self._numeric_values(dataframe[column])

            if values.notna().sum() == 0:
                errors.append(
                    f"Column '{column}' contains no usable numeric values."
                )

    def _validate_correlation(
        self,
        dataframe: pd.DataFrame,
        columns: list[str],
        parameters: dict[str, Any],
        errors: list[str],
        warnings: list[str],
    ) -> None:
        if len(columns) != 2:
            errors.append(
                "Correlation requires exactly two selected columns."
            )
            return

        method = parameters.get("method", "pearson")

        if method not in {"pearson", "spearman"}:
            errors.append(
                "Correlation method must be Pearson or Spearman."
            )

        paired = dataframe[columns].copy()

        for column in columns:
            if pd.api.types.is_numeric_dtype(paired[column]):
                paired[column] = pd.to_numeric(
                    paired[column],
                    errors="coerce",
                )
            else:
                numeric = self._numeric_values(paired[column])

                if numeric.notna().mean() >= 0.90:
                    paired[column] = numeric

        paired = paired.replace(
            [np.inf, -np.inf],
            np.nan,
        ).dropna()

        if len(paired) < self.MIN_SAMPLE_SIZE:
            errors.append(
                "At least three complete paired observations "
                "are required for correlation analysis."
            )
            return

        first = paired[columns[0]]
        second = paired[columns[1]]

        first_numeric = pd.api.types.is_numeric_dtype(first)
        second_numeric = pd.api.types.is_numeric_dtype(second)

        if first_numeric and second_numeric:
            if first.nunique() < 2 or second.nunique() < 2:
                errors.append(
                    "Both numeric columns must contain variation."
                )

        elif first_numeric or second_numeric:
            categorical = second if first_numeric else first

            if categorical.nunique() < 2:
                errors.append(
                    "The categorical column must contain at least "
                    "two distinct categories."
                )

            if categorical.nunique() > self.MAX_GROUPS:
                errors.append(
                    "The categorical column has too many distinct "
                    "values for this comparison."
                )

        else:
            if first.nunique() < 2 or second.nunique() < 2:
                errors.append(
                    "Both categorical columns need at least "
                    "two distinct categories."
                )

            if (
                first.nunique() > self.MAX_GROUPS
                or second.nunique() > self.MAX_GROUPS
            ):
                errors.append(
                    "Too many categories for a reliable "
                    "categorical association test."
                )

            warnings.append(
                "Categorical association uses a chi-square test. "
                "Expected cell frequencies should be checked."
            )

    def _validate_grouping(
        self,
        dataframe: pd.DataFrame,
        columns: list[str],
        group_by: list[str],
        errors: list[str],
        warnings: list[str],
    ) -> None:
        if not group_by:
            errors.append(
                "At least one grouping column is required."
            )
            return

        if len(group_by) > 3:
            errors.append(
                "Grouping by more than three columns is not supported."
            )

        group_count = (
            dataframe[group_by]
            .drop_duplicates()
            .shape[0]
        )

        if group_count > 1000:
            warnings.append(
                "Grouping produces more than 1,000 groups. "
                "The displayed result may be truncated."
            )

        for column in columns:
            if self._numeric_values(
                dataframe[column]
            ).notna().sum() == 0:
                warnings.append(
                    f"'{column}' has no usable numeric values and "
                    "will not be used as a numeric metric."
                )

    def _validate_filters(
        self,
        dataframe: pd.DataFrame,
        filters: Any,
    ) -> list[str]:
        """Validate filters before they reach the analysis engine."""

        errors: list[str] = []

        if not isinstance(filters, list):
            return ["Filters must be provided as a list."]

        if len(filters) > self.MAX_FILTERS:
            return [
                f"No more than {self.MAX_FILTERS} filters are allowed."
            ]

        allowed_operators = {"==", "!=", ">", ">=", "<", "<="}

        for index, item in enumerate(filters):
            prefix = f"Filter {index + 1}"

            if not isinstance(item, dict):
                errors.append(f"{prefix} must be an object.")
                continue

            column = item.get("column")
            operator = item.get("operator")
            value = item.get("value")

            if (
                not isinstance(column, str)
                or column not in dataframe.columns
            ):
                errors.append(
                    f"{prefix} references an unknown column."
                )
                continue

            if operator not in allowed_operators:
                errors.append(
                    f"{prefix} uses an unsupported operator."
                )
                continue

            if value is None or isinstance(value, (dict, list)):
                errors.append(f"{prefix} has an invalid value.")
                continue

            if isinstance(value, float) and not np.isfinite(value):
                errors.append(
                    f"{prefix} must have a finite numeric value."
                )
                continue

            if operator not in {"==", "!="}:
                if (
                    isinstance(value, bool)
                    or not isinstance(value, (int, float))
                ):
                    errors.append(
                        f"{prefix} requires a numeric value "
                        f"for {operator}."
                    )
                    continue

                if not np.isfinite(value):
                    errors.append(
                        f"{prefix} must have a finite numeric value."
                    )
                    continue

                numeric_values = self._numeric_values(
                    dataframe[column]
                )

                if numeric_values.notna().sum() == 0:
                    errors.append(
                        f"{prefix} uses a numeric comparison "
                        "on a non-numeric column."
                    )

        return errors

    @staticmethod
    def _numeric_values(series: pd.Series) -> pd.Series:
        if pd.api.types.is_numeric_dtype(series):
            return pd.to_numeric(series, errors="coerce")

        text = series.astype("string").str.strip()

        cleaned = (
            text.str.replace(
                r"[,\u20B9$\u20AC\u00A3%]",
                "",
                regex=True,
            )
            .str.replace(
                r"^\((.*)\)$",
                r"-\1",
                regex=True,
            )
        )

        return pd.to_numeric(cleaned, errors="coerce")

    @staticmethod
    def _invalid(message: str) -> dict[str, Any]:
        return {
            "valid": False,
            "errors": [message],
            "warnings": [],
        }

    @staticmethod
    def _result(
        valid: bool,
        errors: list[str],
        warnings: list[str],
    ) -> dict[str, Any]:
        return {
            "valid": valid,
            "errors": errors,
            "warnings": warnings,
        }
