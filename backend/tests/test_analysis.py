"""Tests for the analysis service (profiling, cleaning reports)."""
import pytest
import pandas as pd
import numpy as np


def test_profile_numeric_column():
    """Test profiling a numeric column."""
    from app.services.profiling import DataProfiler

    profiler = DataProfiler()
    df = pd.DataFrame({"test_col": [1.0, 2.0, 3.0, 4.0, 5.0]})
    result = profiler.profile(df)

    columns = result.get("columns", [])
    col = next((c for c in columns if c["name"] == "test_col"), None)
    assert col is not None
    assert col["dtype"] == "float64"
    assert col["missing_count"] == 0


def test_profile_categorical_column():
    """Test profiling a categorical column."""
    from app.services.profiling import DataProfiler

    profiler = DataProfiler()
    df = pd.DataFrame({"cat_col": ["a", "b", "a", "c", "b"]})
    result = profiler.profile(df)

    columns = result.get("columns", [])
    col = next((c for c in columns if c["name"] == "cat_col"), None)
    assert col is not None
    assert col["dtype"] == "object"
    assert col["missing_count"] == 0


def test_profile_column_with_missing():
    """Test profiling a column with missing values."""
    from app.services.profiling import DataProfiler

    profiler = DataProfiler()
    df = pd.DataFrame({"miss_col": [1.0, None, 3.0, None, 5.0]})
    result = profiler.profile(df)

    columns = result.get("columns", [])
    col = next((c for c in columns if c["name"] == "miss_col"), None)
    assert col is not None
    assert col["missing_count"] == 2


def test_profile_datetime_column():
    """Test profiling a datetime column."""
    from app.services.profiling import DataProfiler

    profiler = DataProfiler()
    df = pd.DataFrame({"date_col": pd.to_datetime(["2024-01-01", "2024-06-15", "2024-12-31"])})
    result = profiler.profile(df)

    columns = result.get("columns", [])
    col = next((c for c in columns if c["name"] == "date_col"), None)
    assert col is not None
    assert "datetime" in col["dtype"]
    assert col["missing_count"] == 0


def test_profile_mixed_dataframe():
    """Test profiling a mixed-type dataframe."""
    from app.services.profiling import DataProfiler

    profiler = DataProfiler()
    df = pd.DataFrame({
        "col1": [1, 2, None, 4, 5],
        "col2": ["a", "b", "a", None, "c"],
        "col3": [1.0, 2.0, 3.0, 4.0, 5.0],
    })
    result = profiler.profile(df)

    columns = result.get("columns", [])
    assert len(columns) == 3
    names = [c["name"] for c in columns]
    assert "col1" in names
    assert "col2" in names
    assert "col3" in names
