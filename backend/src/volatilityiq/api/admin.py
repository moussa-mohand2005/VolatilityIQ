"""Operator-only job submission. The HTTP process never runs ingestion."""

import os
import sqlite3
from datetime import UTC, datetime
from pathlib import Path
from secrets import compare_digest
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from volatilityiq.ingestion.policy import DataPolicy, read_policy, save_policy
from volatilityiq.quality.daily import expected_sessions, latest_completed_session
from volatilityiq.storage.jobs import (
    Job,
    JobNotRetryable,
    JobRequest,
    QueueFull,
    enqueue,
    list_jobs,
    retry_job,
)

_bearer = HTTPBearer(auto_error=False)


def _configured_token() -> str | None:
    value = os.getenv("VOLATILITYIQ_ADMIN_TOKEN", "")
    return value if len(value.strip()) >= 32 else None


def _operator(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]) -> None:
    token = _configured_token()
    if token is None:
        raise HTTPException(503, detail={"code": "OPERATOR_DISABLED"})
    if credentials is None or not compare_digest(credentials.credentials.encode(), token.encode()):
        raise HTTPException(401, detail={"code": "OPERATOR_REQUIRED"}, headers={"WWW-Authenticate": "Bearer"})


def admin_router(root: Path) -> APIRouter:
    router = APIRouter(prefix="/api/v1/admin", tags=["operations"])
    authorization = [Depends(_operator)]

    @router.get("/capabilities")
    def capabilities() -> dict[str, bool]:
        return {"enabled": _configured_token() is not None}

    @router.get("/data-policy", dependencies=authorization)
    def get_policy() -> DataPolicy:
        try:
            return read_policy(root) or DataPolicy()
        except (OSError, ValueError) as exc:
            raise HTTPException(503, detail={"code": "DATA_POLICY_UNAVAILABLE"}) from exc

    @router.put("/data-policy", dependencies=authorization)
    def update_policy(policy: DataPolicy) -> DataPolicy:
        try:
            save_policy(root, policy)
        except OSError as exc:
            raise HTTPException(503, detail={"code": "DATA_POLICY_UNAVAILABLE"}) from exc
        return policy

    @router.get("/jobs", dependencies=authorization)
    def jobs(limit: int = Query(default=30, ge=1, le=100)) -> list[Job]:
        try:
            return list_jobs(root, limit)
        except sqlite3.Error as exc:
            raise HTTPException(503, detail={"code": "QUEUE_UNAVAILABLE"}) from exc

    @router.post("/jobs", status_code=202, dependencies=authorization)
    def submit(request: JobRequest) -> Job:
        if request.start_date is not None:
            cutoff = latest_completed_session(datetime.now(UTC))
            try:
                valid = request.start_date <= cutoff and len(expected_sessions(request.start_date, cutoff)) > 0
            except ValueError:
                valid = False
            if not valid:
                raise HTTPException(422, detail={"code": "INVALID_BACKFILL_START"})
        try:
            return enqueue(root, request)
        except QueueFull as exc:
            raise HTTPException(429, detail={"code": "QUEUE_FULL"}) from exc
        except sqlite3.Error as exc:
            raise HTTPException(503, detail={"code": "QUEUE_UNAVAILABLE"}) from exc

    @router.post("/jobs/{job_id}/retry", status_code=202, dependencies=authorization)
    def retry(job_id: str) -> Job:
        try:
            return retry_job(root, job_id)
        except KeyError as exc:
            raise HTTPException(404, detail={"code": "UNKNOWN_JOB"}) from exc
        except JobNotRetryable as exc:
            raise HTTPException(409, detail={"code": "JOB_NOT_RETRYABLE"}) from exc
        except QueueFull as exc:
            raise HTTPException(429, detail={"code": "QUEUE_FULL"}) from exc
        except sqlite3.Error as exc:
            raise HTTPException(503, detail={"code": "QUEUE_UNAVAILABLE"}) from exc

    return router
