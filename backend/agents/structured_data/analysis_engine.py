
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

from .statistical_methods import StatisticalMethods


class AnalysisEngine:
    """Execute structured analysis plans using local calculations."""

    def __init__(self) -> None:
        self.statistics = StatisticalMethods()

    def execute(
        self,
        dataframe: pd.DataFrame,
        plan: dict[str, Any],
    ) -> dict[str, Any]:
        operation = plan.get("operation", "unknown")
        columns = plan.get("columns", [])
        group_by = plan.get("group_by", [])
        parameters = plan.get("parameters", {})
        filters = plan.get("filters", [])

        # Apply filters before executing any analysis operation.
        dataframe = self._apply_filters(dataframe, filters)

        if operation == "overview":
            return self._overview(dataframe)

        if operation == "missing_values":
            return self._missing_values(dataframe)

        if operation == "duplicates":
            return self._duplicates(dataframe)

        if operation == "column_list":
            return self._column_list(dataframe)

        if operation == "row_count":
            return {"row_count": len(dataframe)}

        if operation == "unique":
            return self._unique(dataframe, columns)

        if operation == "correlation":
            return self._correlation(dataframe, columns, parameters)

        if operation == "group_analysis":
            return self._group_analysis(
                dataframe,
                columns,
                group_by,
                parameters,
            )

        if operation in {
            "mean",
            "median",
            "sum",
            "minimum",
            "maximum",
            "standard_deviation",
            "variance",
        }:
            return self._numeric_summary(dataframe, operation, columns)

        if operation == "count":
            return self._count(dataframe, columns)

        if operation == "percentage":
            return self._percentage(dataframe, columns)

        if operation == "distribution":
            return self._distribution(dataframe, columns)

        if operation == "top_n":
            return self._ranking(dataframe, columns, parameters, ascending=False)

        if operation == "bottom_n":
            return self._ranking(dataframe, columns, parameters, ascending=True)

        if operation == "percentile":
            return self._percentile(dataframe, columns, parameters)

        return {
            "error": (
                f"The requested operation '{operation}' is not supported yet."
            )
        }

    def _overview(self, df: pd.DataFrame) -> dict[str, Any]:
        numeric = pd.DataFrame({
            column: self._numeric_series(df[column])
            for column in df.columns
            if self._numeric_series(df[column]).notna().any()
        })

        numeric_summary = {}
        for column in numeric.columns:
            values = numeric[column].dropna()
            if values.empty:
                continue

            numeric_summary[str(column)] = {
                "mean": self._safe_number(values.mean()),
                "median": self._safe_number(values.median()),
                "minimum": self._safe_number(values.min()),
                "maximum": self._safe_number(values.max()),
                "standard_deviation": self._safe_number(values.std()),
            }

        return {
            "row_count": len(df),
            "column_count": len(df.columns),
            "columns": [str(column) for column in df.columns],
            "duplicate_rows": int(df.duplicated().sum()),
            "missing_cells": int(df.isna().sum().sum()),
            "numeric_summary": numeric_summary,
        }

    def _missing_values(self, df: pd.DataFrame) -> dict[str, Any]:
        missing = df.isna().sum()

        return {
            "total_missing_cells": int(missing.sum()),
            "columns": {
                str(column): {
                    "count": int(count),
                    "percentage": round(
                        float(count / len(df) * 100), 2
                    ) if len(df) else 0.0,
                }
                for column, count in missing.items()
                if count > 0
            },
        }

    @staticmethod
    def _duplicates(df: pd.DataFrame) -> dict[str, Any]:
        return {
            "duplicate_rows": int(df.duplicated().sum()),
            "unique_rows": int(len(df.drop_duplicates())),
        }

    @staticmethod
    def _column_list(df: pd.DataFrame) -> dict[str, Any]:
        return {
            "columns": [str(column) for column in df.columns],
            "column_count": len(df.columns),
        }

    def _unique(
        self,
        df: pd.DataFrame,
        columns: list[str],
    ) -> dict[str, Any]:
        target_columns = self._resolve_columns(df, columns)

        if not target_columns:
            raise ValueError("Please specify a valid column.")

        results = {}
        for column in target_columns:
            values = df[column].dropna().drop_duplicates()
            results[column] = {
                "unique_count": int(values.size),
                "values": [str(value) for value in values.head(100)],
                "truncated": bool(values.size > 100),
            }

        return {"unique_values": results}

    def _correlation(
        self,
        df: pd.DataFrame,
        columns: list[str],
        parameters: dict[str, Any],
    ) -> dict[str, Any]:
        if len(columns) != 2:
            raise ValueError("Correlation requires exactly two columns.")

        result = self.statistics.analyze_relationship(
            df,
            columns[0],
            columns[1],
            method=parameters.get("method", "pearson"),
        )

        return {
            "columns": columns,
            **result,
        }

    
    def _group_analysis(
        self,
        df: pd.DataFrame,
        columns: list[str],
        group_by: list[str],
        parameters=None,
    ) -> dict[str, Any]:
        parameters = parameters or {}

        if not group_by:
            raise ValueError("A grouping column is required.")

        self._validate_columns(df, group_by)

        metrics = self._resolve_columns(df, columns)
        working = df[group_by].copy()

        # Numeric grouping: convert numeric values into ranges.
        if parameters.get("numeric_grouping"):
            bins = int(parameters.get("bins", 5))

            if not 2 <= bins <= 20:
                raise ValueError("Numeric grouping bins must be between 2 and 20.")

            for column in group_by:
                numeric_values = self._numeric_series(df[column])

                if numeric_values.notna().sum() < 2:
                    raise ValueError(
                        f"Not enough numeric values to group '{column}'."
                    )

                if numeric_values.nunique() < 2:
                    raise ValueError(
                        f"Column '{column}' must contain at least two distinct values."
                    )

                working[column] = pd.cut(
                    numeric_values,
                    bins=bins,
                    include_lowest=True,
                ).astype("string")

        aggregation = parameters.get("aggregation", "mean")

        aggregation_map = {
            "mean": "mean",
            "median": "median",
            "sum": "sum",
            "min": "min",
            "max": "max",
            "count": "count",
            "std": "std",
            "var": "var",
        }

        if aggregation not in aggregation_map:
            raise ValueError(
                f"Unsupported group aggregation: {aggregation}"
            )

        valid_metrics = []

        for column in metrics:
            numeric_values = self._numeric_series(df[column])

            if numeric_values.notna().sum() >= 2:
                working[column] = numeric_values
                valid_metrics.append(column)

        grouped = working.groupby(
            group_by,
            dropna=False,
            observed=True,
        )

        if valid_metrics:
            result = grouped[valid_metrics].agg(
                aggregation_map[aggregation]
            )

            result = result.rename(
                columns={
                    column: f"{column}_{aggregation}"
                    for column in valid_metrics
                }
            )

            result = result.reset_index()

        else:
            result = grouped.size().reset_index(name="count")

        # Rank groups using the requested aggregation.
        if parameters.get("rank_groups") and valid_metrics:
            direction = parameters.get("direction", "desc")

            if direction not in {"asc", "desc"}:
                raise ValueError(
                    "Ranking direction must be 'asc' or 'desc'."
                )

            sort_column = f"{valid_metrics[0]}_{aggregation}"

            result = result.sort_values(
                by=sort_column,
                ascending=(direction == "asc"),
                na_position="last",
            )

        limit = parameters.get("limit")

        if limit is not None:
            result = result.head(
                max(1, min(int(limit), 100))
            )

        total_groups = len(result)

        return {
            "group_by": group_by,
            "metrics": valid_metrics,
            "aggregation": aggregation,
            "ranked": bool(parameters.get("rank_groups")),
            "rows": (
                result.head(500)
                .replace({np.nan: None})
                .to_dict(orient="records")
            ),
            "truncated": total_groups > 500,
        }


    def _numeric_summary(
        self,
        df: pd.DataFrame,
        operation: str,
        columns: list[str],
    ) -> dict[str, Any]:
        targets = self._resolve_columns(df, columns)

        if not targets:
            targets = [
                str(column)
                for column in df.select_dtypes(include="number").columns
            ]

        results = {}

        methods = {
            "mean": "mean",
            "median": "median",
            "sum": "sum",
            "minimum": "min",
            "maximum": "max",
            "standard_deviation": "std",
            "variance": "var",
        }

        for column in targets:
            values = self._numeric_series(df[column])

            if values.empty:
                continue

            method = methods[operation]
            value = getattr(values, method)()

            results[column] = {
                "value": self._safe_number(value),
                "valid_count": int(values.count()),
                "missing_or_invalid_count": int(
                    len(df) - values.count()
                ),
            }

        if not results:
            raise ValueError(
                "No usable numeric values were found in the selected columns."
            )

        return {
            "operation": operation,
            "results": results,
        }

    def _count(
        self,
        df: pd.DataFrame,
        columns: list[str],
    ) -> dict[str, Any]:
        targets = self._resolve_columns(df, columns)

        if not targets:
            return {"row_count": len(df)}

        return {
            "counts": {
                column: int(df[column].count())
                for column in targets
            }
        }

    def _percentage(
        self,
        df: pd.DataFrame,
        columns: list[str],
    ) -> dict[str, Any]:
        targets = self._resolve_columns(df, columns)

        if len(targets) != 1:
            raise ValueError(
                "Percentage analysis requires one categorical column."
            )

        column = targets[0]
        counts = df[column].value_counts(dropna=False)
        denominator = len(df)

        return {
            "column": column,
            "distribution": [
                {
                    "value": str(value),
                    "count": int(count),
                    "percentage": round(
                        float(count / denominator * 100), 2
                    ) if denominator else 0.0,
                }
                for value, count in counts.items()
            ],
        }

    def _distribution(
        self,
        df: pd.DataFrame,
        columns: list[str],
    ) -> dict[str, Any]:
        targets = self._resolve_columns(df, columns)

        if len(targets) != 1:
            raise ValueError(
                "Distribution analysis requires one column."
            )

        column = targets[0]
        series = df[column]

        if pd.api.types.is_numeric_dtype(series):
            values = self._numeric_series(series)

            if values.empty:
                raise ValueError("No valid numeric values found.")

            return {
                "column": column,
                "type": "numeric",
                "count": int(values.count()),
                "mean": self._safe_number(values.mean()),
                "median": self._safe_number(values.median()),
                "standard_deviation": self._safe_number(values.std()),
                "minimum": self._safe_number(values.min()),
                "maximum": self._safe_number(values.max()),
                "quantiles": {
                    str(q): self._safe_number(values.quantile(q))
                    for q in [0.25, 0.50, 0.75]
                },
            }

        return {
            "column": column,
            "type": "categorical",
            "distribution": [
                {
                    "value": str(value),
                    "count": int(count),
                    "percentage": round(
                        float(count / len(df) * 100), 2
                    ) if len(df) else 0.0,
                }
                for value, count in series.value_counts(
                    dropna=False
                ).items()
            ],
        }

    def _ranking(
        self,
        df: pd.DataFrame,
        columns: list[str],
        parameters: dict[str, Any],
        ascending: bool,
    ) -> dict[str, Any]:
        targets = self._resolve_columns(df, columns)

        if len(targets) != 1:
            raise ValueError(
                "Ranking requires one column to rank."
            )

        column = targets[0]
        values = self._numeric_series(df[column])

        if values.empty:
            raise ValueError("No valid numeric values found.")

        limit = max(1, min(int(parameters.get("limit", 5)), 100))

        ranked = values.sort_values(
            ascending=ascending,
            kind="stable",
        ).head(limit)

        return {
            "column": column,
            "direction": "bottom" if ascending else "top",
            "rows": [
                {
                    "index": str(index),
                    "value": self._safe_number(value),
                }
                for index, value in ranked.items()
            ],
        }

    def _percentile(
        self,
        df: pd.DataFrame,
        columns: list[str],
        parameters: dict[str, Any],
    ) -> dict[str, Any]:
        targets = self._resolve_columns(df, columns)

        if len(targets) != 1:
            raise ValueError(
                "Percentile analysis requires one numeric column."
            )

        percentile = float(parameters.get("percentile", 50))

        if not 0 <= percentile <= 100:
            raise ValueError("Percentile must be between 0 and 100.")

        values = self._numeric_series(df[targets[0]])

        if values.empty:
            raise ValueError("No valid numeric values found.")

        return {
            "column": targets[0],
            "percentile": percentile,
            "value": self._safe_number(
                np.percentile(values, percentile)
            ),
            "sample_size": int(values.count()),
        }

    
    @staticmethod
    def _numeric_series(series: pd.Series) -> pd.Series:
        if pd.api.types.is_numeric_dtype(series):
            return pd.to_numeric(series, errors="coerce").dropna()

        text = series.astype("string").str.strip()

        # Handle commas, percentages, currency symbols and accounting negatives.
        cleaned = (
            text.str.replace(",", "", regex=False)
            .str.replace(r"^\((.*)\)$", r"-\1", regex=True)
            .str.replace(r"^[^\d+\-.]+", "", regex=True)
            .str.replace(r"[^\d.]+$", "", regex=True)
        )

        return pd.to_numeric(cleaned, errors="coerce").dropna()


    @staticmethod
    def _resolve_columns(
        df: pd.DataFrame,
        columns: list[str],
    ) -> list[str]:
        return [
            column for column in columns
            if column in df.columns
        ]

    @staticmethod
    def _validate_columns(
        df: pd.DataFrame,
        columns: list[str],
    ) -> None:
        missing = [
            column for column in columns
            if column not in df.columns
        ]

        if missing:
            raise ValueError(
                f"Unknown columns: {', '.join(missing)}"
            )

    @staticmethod
    def _safe_number(value: Any) -> float | int | None:
        if pd.isna(value):
            return None

        value = float(value)

        if not np.isfinite(value):
            return None
        return int(value) if value.is_integer() else round(value, 6)
    
    def _apply_filters(
        self,
        dataframe: pd.DataFrame,
        filters: list[dict[str, Any]] | None,
    ) -> pd.DataFrame:
        """Apply validated filters sequentially using AND logic."""

        if not filters:
            return dataframe

        if not isinstance(filters, list):
            raise ValueError("Filters must be provided as a list.")

        result = dataframe
        allowed_operators = {"==", "!=", ">", ">=", "<", "<="}

        for item in filters:
            if not isinstance(item, dict):
                raise ValueError("Each filter must be an object.")

            column = item.get("column")
            operator = item.get("operator")
            value = item.get("value")

            if column not in result.columns:
                raise ValueError(f"Unknown filter column: {column}")

            if operator not in allowed_operators:
                raise ValueError(
                    f"Unsupported filter operator: {operator}"
                )

            series = result[column]

            # Use numeric comparison when the filter value is numeric.
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                comparable = self._numeric_series(series).reindex(
                    result.index
                )

                if operator == "==":
                    mask = comparable == value
                elif operator == "!=":
                    mask = comparable != value
                elif operator == ">":
                    mask = comparable > value
                elif operator == ">=":
                    mask = comparable >= value
                elif operator == "<":
                    mask = comparable < value
                else:
                    mask = comparable <= value
            else:
                if operator not in {"==", "!="}:
                    raise ValueError(
                        f"Operator {operator} requires a numeric filter value."
                    )

                comparable = (
                    series.astype("string")
                    .str.strip()
                    .str.casefold()
                )
                expected = str(value).strip().casefold()

                if operator == "==":
                    mask = comparable == expected
                else:
                    mask = comparable != expected

            result = result.loc[mask.fillna(False)]

        return result
