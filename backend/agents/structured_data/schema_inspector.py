
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd


@dataclass
class ColumnProfile:
    name: str
    data_type: str
    pandas_dtype: str
    missing_count: int
    missing_percentage: float
    unique_count: int
    examples: list[Any]


@dataclass
class DatasetProfile:
    row_count: int
    column_count: int
    duplicate_rows: int
    columns: list[ColumnProfile]

    def to_dict(self) -> dict[str, Any]:
        return {
            "row_count": self.row_count,
            "column_count": self.column_count,
            "duplicate_rows": self.duplicate_rows,
            "columns": [
                {
                    "name": column.name,
                    "data_type": column.data_type,
                    "pandas_dtype": column.pandas_dtype,
                    "missing_count": column.missing_count,
                    "missing_percentage": column.missing_percentage,
                    "unique_count": column.unique_count,
                    "examples": column.examples,
                }
                for column in self.columns
            ],
        }


class SchemaInspector:
    """Infer useful column types and dataset metadata for arbitrary CSV files."""

    NUMERIC_THRESHOLD = 0.90
    DATETIME_THRESHOLD = 0.90
    MAX_EXAMPLES = 5

    def inspect(self, dataframe: pd.DataFrame) -> DatasetProfile:
        if not isinstance(dataframe, pd.DataFrame):
            raise TypeError("Expected a pandas DataFrame.")

        profiles = [
            self._inspect_column(name, dataframe[name])
            for name in dataframe.columns
        ]

        return DatasetProfile(
            row_count=len(dataframe),
            column_count=len(dataframe.columns),
            duplicate_rows=int(dataframe.duplicated().sum()),
            columns=profiles,
        )

    def _inspect_column(
        self,
        name: str,
        series: pd.Series,
    ) -> ColumnProfile:
        missing_count = int(series.isna().sum())
        non_missing = series.dropna()
        unique_count = int(non_missing.nunique(dropna=True))

        data_type = self._infer_type(series, non_missing)

        examples = [
            self._safe_value(value)
            for value in non_missing.drop_duplicates().head(self.MAX_EXAMPLES)
        ]

        percentage = (
            round(missing_count / len(series) * 100, 2)
            if len(series)
            else 0.0
        )

        return ColumnProfile(
            name=str(name),
            data_type=data_type,
            pandas_dtype=str(series.dtype),
            missing_count=missing_count,
            missing_percentage=percentage,
            unique_count=unique_count,
            examples=examples,
        )

    def _infer_type(
        self,
        original: pd.Series,
        non_missing: pd.Series,
    ) -> str:
        if non_missing.empty:
            return "empty"

        if pd.api.types.is_bool_dtype(original):
            return "boolean"

        if pd.api.types.is_numeric_dtype(original):
            return "numeric"

        if pd.api.types.is_datetime64_any_dtype(original):
            return "datetime"

        text = non_missing.astype("string").str.strip()
        missing_tokens = {
            "", "na", "n/a", "nan", "null", "none", "-", "--"
        }
        text = text[
            ~text.str.casefold().isin(missing_tokens)
        ]

        if text.empty:
            return "empty"

        # Numeric-looking strings, including currency and percentages.
        numeric_text = (
            text.str.replace(r"[,\u20B9$\u20AC\u00A3%]", "", regex=True)
            .str.replace(r"^\((.*)\)$", r"-\1", regex=True)
        )
        numeric_values = pd.to_numeric(numeric_text, errors="coerce")

        numeric_ratio = float(numeric_values.notna().mean())

        if numeric_ratio >= self.NUMERIC_THRESHOLD:
            return "numeric"

        # Only classify as datetime when most values parse successfully.
        datetime_values = pd.to_datetime(
            text,
            errors="coerce",
            format="mixed",
        )
        datetime_ratio = float(datetime_values.notna().mean())

        if datetime_ratio >= self.DATETIME_THRESHOLD:
            return "datetime"

        # Low-cardinality text is likely categorical.
        unique_count = int(text.nunique())
        unique_ratio = unique_count / len(text)

        if unique_count <= 30 or unique_ratio <= 0.05:
            return "categorical"

        return "text"

    @staticmethod
    def _safe_value(value: Any) -> Any:
        if isinstance(value, np.generic):
            value = value.item()

        if isinstance(value, pd.Timestamp):
            return value.isoformat()

        if pd.isna(value):
            return None

        if isinstance(value, (str, int, float, bool)):
            return value

        return str(value)
