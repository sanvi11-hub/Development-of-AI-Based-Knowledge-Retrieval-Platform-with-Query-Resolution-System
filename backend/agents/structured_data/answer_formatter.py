
from __future__ import annotations

import json
import math
from typing import Any

import numpy as np
import pandas as pd


class AnswerFormatter:
    """Convert validated analysis results into readable answers."""

    def format(
        self,
        question: str,
        operation: str,
        result: dict[str, Any],
        dataset_name: str | None = None,
        warnings: list[str] | None = None,
    ) -> dict[str, Any]:
        if not isinstance(result, dict):
            result = {"value": result}

        warnings = warnings or []

        answer = self._build_answer(
            operation,
            result,
            dataset_name,
        )

        return {
            "success": not bool(result.get("error")),
            "question": question,
            "answer": answer,
            "operation": operation,
            "result": self._json_safe(result),
            "dataset": dataset_name,
            "warnings": warnings,
        }

    def _build_answer(
        self,
        operation: str,
        result: dict[str, Any],
        dataset_name: str | None,
    ) -> str:
        prefix = (
            f"Analysis of **{dataset_name}**: "
            if dataset_name
            else ""
        )

        if "error" in result:
            return str(result["error"])

        if operation == "overview":
            return prefix + self._overview(result)

        if operation == "missing_values":
            return prefix + self._missing_values(result)

        if operation == "duplicates":
            return prefix + self._duplicates(result)

        if operation == "column_list":
            columns = result.get("columns", [])
            return (
                prefix
                + f"The dataset contains **{len(columns)} columns**:\n"
                + self._bullet_list(columns)
            )

        if operation == "row_count":
            return prefix + (
                f"The dataset contains **{result.get('row_count', 0):,} rows**."
            )

        if operation == "unique":
            return prefix + self._unique(result)

        if operation == "correlation":
            return prefix + self._correlation(result)

        if operation == "group_analysis":
            return prefix + self._group_analysis(result)

        if operation in {
            "mean",
            "median",
            "sum",
            "minimum",
            "maximum",
            "standard_deviation",
            "variance",
        }:
            return prefix + self._numeric_summary(result)

        if operation == "count":
            return prefix + self._count(result)

        if operation == "percentage":
            return prefix + self._distribution_table(result)

        if operation == "distribution":
            return prefix + self._distribution(result)

        if operation in {"top_n", "bottom_n"}:
            return prefix + self._ranking(result)

        if operation == "percentile":
            return prefix + self._percentile(result)

        return prefix + self._generic_result(result)

    def _overview(self, result: dict[str, Any]) -> str:
        lines = [
            "**Dataset overview**",
            f"- Rows: {result.get('row_count', 0):,}",
            f"- Columns: {result.get('column_count', 0):,}",
            f"- Duplicate rows: {result.get('duplicate_rows', 0):,}",
            f"- Missing cells: {result.get('missing_cells', 0):,}",
        ]

        summaries = result.get("numeric_summary", {})

        if summaries:
            lines.append("\n**Numeric column summaries**")
            lines.append(
                "| Column | Mean | Median | Minimum | Maximum |"
            )
            lines.append("|---|---:|---:|---:|---:|")

            for column, values in summaries.items():
                lines.append(
                    f"| {column} "
                    f"| {self._display(values.get('mean'))} "
                    f"| {self._display(values.get('median'))} "
                    f"| {self._display(values.get('minimum'))} "
                    f"| {self._display(values.get('maximum'))} |"
                )

        return "\n".join(lines)

    def _missing_values(self, result: dict[str, Any]) -> str:
        total = result.get("total_missing_cells", 0)
        columns = result.get("columns", {})

        if not total:
            return "No missing values were found in the dataset."

        lines = [
            f"Found **{total:,} missing cells**.",
            "",
            "| Column | Missing values | Percentage |",
            "|---|---:|---:|",
        ]

        for column, values in columns.items():
            lines.append(
                f"| {column} "
                f"| {values.get('count', 0):,} "
                f"| {values.get('percentage', 0):.2f}% |"
            )

        return "\n".join(lines)

    @staticmethod
    def _duplicates(result: dict[str, Any]) -> str:
        return (
            f"Found **{result.get('duplicate_rows', 0):,} duplicate rows**. "
            f"The dataset contains "
            f"**{result.get('unique_rows', 0):,} unique rows**."
        )

    def _unique(self, result: dict[str, Any]) -> str:
        unique_values = result.get("unique_values", {})
        lines = []

        for column, details in unique_values.items():
            lines.append(
                f"**{column}** has "
                f"**{details.get('unique_count', 0):,} unique values.**"
            )

            values = details.get("values", [])
            if values:
                lines.append(self._bullet_list(values))

            if details.get("truncated"):
                lines.append(
                    "_Only the first 100 unique values are displayed._"
                )

        return "\n".join(lines)

    def _correlation(self, result: dict[str, Any]) -> str:
        columns = result.get("columns", [])
        method = result.get("method", "Statistical test")

        if "coefficient" in result:
            coefficient = result["coefficient"]
            interpretation = result.get("interpretation", "")
            p_value = result.get("p_value")

            lines = [
                f"**{method}** between "
                f"**{' and '.join(columns)}**:",
                f"- Coefficient: **{coefficient:.4f}**",
                f"- Interpretation: {interpretation}",
                f"- Sample size: {result.get('sample_size', 0):,}",
            ]

            if p_value is not None:
                lines.append(f"- P-value: **{p_value:.6g}**")

            lines.append(
                "\nCorrelation does not establish causation."
            )

            return "\n".join(lines)

        lines = [
            f"**{method}** between "
            f"**{' and '.join(columns)}**:"
        ]

        for key in (
            "statistic",
            "chi_square",
            "degrees_of_freedom",
            "cramers_v",
            "p_value",
            "group_count",
            "sample_size",
        ):
            if key in result:
                lines.append(
                    f"- {key.replace('_', ' ').title()}: "
                    f"**{self._display(result[key])}**"
                )

        if result.get("expected_frequency_warning"):
            lines.append(
                "- Warning: Some expected cell frequencies are below 5. "
                "The chi-square approximation may be unreliable."
            )

        return "\n".join(lines)

    def _group_analysis(self, result: dict[str, Any]) -> str:
        group_by = result.get("group_by", [])
        rows = result.get("rows", [])

        if not rows:
            return "No grouped results were available."

        columns = list(rows[0].keys())

        lines = [
            f"**Grouped by:** {', '.join(group_by)}",
            "",
            "| " + " | ".join(columns) + " |",
            "| " + " | ".join("---" for _ in columns) + " |",
        ]

        for row in rows[:50]:
            lines.append(
                "| "
                + " | ".join(
                    self._display(row.get(column))
                    for column in columns
                )
                + " |"
            )

        if result.get("truncated") or len(rows) > 50:
            lines.append(
                "\n_Results are limited to the first 50 displayed groups._"
            )

        return "\n".join(lines)

    def _numeric_summary(self, result: dict[str, Any]) -> str:
        operation = result.get("operation", "numeric analysis")
        lines = [
            f"**{operation.replace('_', ' ').title()} results:**"
        ]

        for column, values in result.get("results", {}).items():
            lines.append(
                f"- **{column}:** {self._display(values.get('value'))} "
                f"(valid observations: "
                f"{values.get('valid_count', 0):,})"
            )

        return "\n".join(lines)

    @staticmethod
    def _count(result: dict[str, Any]) -> str:
        if "counts" not in result:
            return (
                f"The dataset contains "
                f"**{result.get('row_count', 0):,} rows**."
            )

        return "\n".join(
            f"- **{column}:** {count:,} non-missing values"
            for column, count in result["counts"].items()
        )

    def _distribution_table(self, result: dict[str, Any]) -> str:
        distribution = result.get("distribution", [])

        lines = [
            f"**Distribution of {result.get('column', 'values')}**",
            "",
            "| Value | Count | Percentage |",
            "|---|---:|---:|",
        ]

        for item in distribution[:100]:
            lines.append(
                f"| {item.get('value')} "
                f"| {item.get('count', 0):,} "
                f"| {item.get('percentage', 0):.2f}% |"
            )

        return "\n".join(lines)

    def _distribution(self, result: dict[str, Any]) -> str:
        if result.get("type") == "numeric":
            lines = [
                f"**Numeric distribution of {result.get('column')}**"
            ]

            for key in (
                "count",
                "mean",
                "median",
                "standard_deviation",
                "minimum",
                "maximum",
            ):
                lines.append(
                    f"- {key.replace('_', ' ').title()}: "
                    f"**{self._display(result.get(key))}**"
                )

            lines.append("\n**Quartiles**")
            for key, value in result.get("quantiles", {}).items():
                lines.append(
                    f"- {key}: **{self._display(value)}**"
                )

            return "\n".join(lines)

        return self._distribution_table(result)

    def _ranking(self, result: dict[str, Any]) -> str:
        direction = result.get("direction", "top")
        column = result.get("column", "value")

        lines = [
            f"**{direction.title()} values in {column}:**"
        ]

        for position, item in enumerate(result.get("rows", []), 1):
            lines.append(
                f"{position}. {item.get('value')} "
                f"(row index: {item.get('index')})"
            )

        return "\n".join(lines)

    def _percentile(self, result: dict[str, Any]) -> str:
        return (
            f"The **{result.get('percentile')}th percentile** of "
            f"**{result.get('column')}** is "
            f"**{self._display(result.get('value'))}** "
            f"(sample size: {result.get('sample_size', 0):,})."
        )

    def _generic_result(self, result: dict[str, Any]) -> str:
        return (
            "Analysis completed. Results:\n\n```json\n"
            + json.dumps(
                self._json_safe(result),
                indent=2,
                ensure_ascii=False,
            )
            + "\n```"
        )

    @staticmethod
    def _bullet_list(values: list[Any]) -> str:
        return "\n".join(f"- {value}" for value in values)

    @staticmethod
    def _display(value: Any) -> str:
        if value is None:
            return "N/A"

        if isinstance(value, (int, np.integer)):
            return f"{int(value):,}"

        if isinstance(value, (float, np.floating)):
            if not math.isfinite(float(value)):
                return "N/A"
            return f"{float(value):,.4f}"

        return str(value)

    @classmethod
    def _json_safe(cls, value: Any) -> Any:
        if isinstance(value, dict):
            return {
                str(key): cls._json_safe(item)
                for key, item in value.items()
            }

        if isinstance(value, (list, tuple)):
            return [cls._json_safe(item) for item in value]

        if isinstance(value, (np.integer,)):
            return int(value)

        if isinstance(value, (np.floating,)):
            return float(value) if np.isfinite(value) else None

        if isinstance(value, np.ndarray):
            return cls._json_safe(value.tolist())

        if isinstance(value, pd.Timestamp):
            return value.isoformat()

        if isinstance(value, float) and not math.isfinite(value):
            return None

        return value
