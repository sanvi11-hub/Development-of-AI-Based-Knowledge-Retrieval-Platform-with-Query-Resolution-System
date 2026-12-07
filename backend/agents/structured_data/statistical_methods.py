
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from scipy import stats


class StatisticalMethods:
    """Select and execute statistical methods based on column types."""

    MIN_SAMPLE_SIZE = 3

    @staticmethod
    def infer_series_type(series: pd.Series) -> str:
        if pd.api.types.is_bool_dtype(series):
            return "binary"

        if pd.api.types.is_numeric_dtype(series):
            return "numeric"

        values = series.dropna()
        if values.empty:
            return "empty"

        if values.nunique() <= 2:
            return "binary"

        if values.nunique() <= 30:
            return "categorical"

        return "text"

    def analyze_relationship(
        self,
        dataframe: pd.DataFrame,
        first_column: str,
        second_column: str,
        method: str = "pearson",
    ) -> dict[str, Any]:
        """Choose a statistically appropriate relationship test."""

        if first_column not in dataframe.columns:
            raise ValueError(f"Column '{first_column}' does not exist.")

        if second_column not in dataframe.columns:
            raise ValueError(f"Column '{second_column}' does not exist.")

        paired = dataframe[[first_column, second_column]].dropna()

        if len(paired) < self.MIN_SAMPLE_SIZE:
            raise ValueError(
                "At least three complete observations are required."
            )

        first = paired[first_column]
        second = paired[second_column]

        first_type = self.infer_series_type(first)
        second_type = self.infer_series_type(second)

        if first_type == "numeric" and second_type == "numeric":
            return self._numeric_correlation(
                first,
                second,
                method,
            )

        if first_type == "numeric" and second_type == "binary":
            return self._point_biserial(second, first)

        if first_type == "binary" and second_type == "numeric":
            return self._point_biserial(first, second)

        if first_type == "numeric" and second_type == "categorical":
            return self._group_comparison(second, first)

        if first_type == "categorical" and second_type == "numeric":
            return self._group_comparison(first, second)

        if first_type in {"binary", "categorical"} and second_type in {
            "binary",
            "categorical",
        }:
            return self._categorical_association(first, second)

        raise ValueError(
            "A supported statistical relationship test could not be "
            "selected for these column types."
        )

    @staticmethod
    def _numeric_correlation(
        first: pd.Series,
        second: pd.Series,
        method: str,
    ) -> dict[str, Any]:
        first = pd.to_numeric(first, errors="coerce")
        second = pd.to_numeric(second, errors="coerce")

        valid = pd.concat([first, second], axis=1).dropna()
        first = valid.iloc[:, 0]
        second = valid.iloc[:, 1]

        if first.nunique() < 2 or second.nunique() < 2:
            raise ValueError(
                "Correlation requires variation in both numeric columns."
            )

        if method == "spearman":
            coefficient, p_value = stats.spearmanr(first, second)
            method_name = "Spearman rank correlation"
        else:
            coefficient, p_value = stats.pearsonr(first, second)
            method_name = "Pearson correlation"

        return {
            "method": method_name,
            "coefficient": float(coefficient),
            "p_value": float(p_value),
            "sample_size": len(valid),
            "interpretation": StatisticalMethods._interpret_correlation(
                float(coefficient)
            ),
        }

    
    @staticmethod
    def _point_biserial(
        category: pd.Series,
        numeric: pd.Series,
    ) -> dict[str, Any]:
        valid = pd.DataFrame({
            "category": category,
            "numeric": pd.to_numeric(numeric, errors="coerce"),
        }).replace([np.inf, -np.inf], np.nan).dropna()

        categories = list(pd.unique(valid["category"]))

        if len(categories) != 2:
            raise ValueError(
                "Point-biserial correlation requires exactly two categories."
            )

        if valid["numeric"].nunique() < 2:
            raise ValueError(
                "The numeric column must contain variation."
            )

        # Explicitly preserve the category order used in the result.
        encoded = pd.Categorical(
            valid["category"],
            categories=categories,
        ).codes

        coefficient, p_value = stats.pointbiserialr(
            encoded,
            valid["numeric"].to_numpy(),
        )

        return {
            "method": "Point-biserial correlation",
            "coefficient": float(coefficient),
            "p_value": float(p_value),
            "sample_size": len(valid),
            "category_encoding": {
                "0": str(categories[0]),
                "1": str(categories[1]),
            },
            "interpretation": (
                f"The coefficient measures the relationship between "
                f"'{categories[1]}' (encoded 1) and "
                f"'{categories[0]}' (encoded 0). "
                "A positive coefficient means the numeric variable "
                "tends to be higher in category 1."
            ),
        }


    @staticmethod
    def _group_comparison(
        category: pd.Series,
        numeric: pd.Series,
    ) -> dict[str, Any]:
        valid = pd.DataFrame({
            "category": category,
            "numeric": pd.to_numeric(numeric, errors="coerce"),
        }).dropna()

        groups = [
            group["numeric"].to_numpy()
            for _, group in valid.groupby("category", observed=True)
            if len(group) > 0
        ]

        if len(groups) < 2:
            raise ValueError(
                "At least two non-empty categories are required."
            )

        if any(len(group) < 2 for group in groups):
            raise ValueError(
                "Each category needs at least two observations "
                "for group comparison."
            )

        if any(np.unique(group).size < 1 for group in groups):
            raise ValueError("A group has no usable numeric observations.")

        if all(np.all(group == group[0]) for group in groups):
            raise ValueError(
                "All groups have constant values; comparison is not useful."
            )

        # Kruskal-Wallis is a rank-based alternative that does not
        # require normally distributed groups.
        statistic, p_value = stats.kruskal(*groups)

        return {
            "method": "Kruskal-Wallis H test",
            "statistic": float(statistic),
            "p_value": float(p_value),
            "group_count": len(groups),
            "sample_size": len(valid),
            "interpretation": (
                "Tests whether the distributions differ across groups. "
                "A significant result does not identify which groups differ."
            ),
        }

    @staticmethod
    def _categorical_association(
        first: pd.Series,
        second: pd.Series,
    ) -> dict[str, Any]:
        table = pd.crosstab(first, second)

        if table.shape[0] < 2 or table.shape[1] < 2:
            raise ValueError(
                "Both categorical columns need at least two categories."
            )

        chi2, p_value, degrees_of_freedom, expected = (
            stats.chi2_contingency(table)
        )

        total = table.to_numpy().sum()
        denominator = min(table.shape[0] - 1, table.shape[1] - 1)

        cramers_v = (
            float(np.sqrt(chi2 / (total * denominator)))
            if total > 0 and denominator > 0
            else None
        )

        return {
            "method": "Chi-square test of independence",
            "chi_square": float(chi2),
            "p_value": float(p_value),
            "degrees_of_freedom": int(degrees_of_freedom),
            "cramers_v": cramers_v,
            "sample_size": int(total),
            "expected_frequency_warning": bool((expected < 5).any()),
        }

    @staticmethod
    def _interpret_correlation(value: float) -> str:
        magnitude = abs(value)

        if magnitude < 0.10:
            strength = "negligible"
        elif magnitude < 0.30:
            strength = "weak"
        elif magnitude < 0.50:
            strength = "moderate"
        elif magnitude < 0.70:
            strength = "strong"
        else:
            strength = "very strong"

        direction = (
            "positive" if value > 0
            else "negative" if value < 0
            else "no"
        )

        return f"{strength} {direction} association"
