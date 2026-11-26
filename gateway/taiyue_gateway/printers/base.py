"""打印机驱动接口（docs/10 §6）。驱动只负责与打印机通信，是否允许开始由云端决定。"""
from __future__ import annotations
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Callable


@dataclass
class Telemetry:
    online: bool = False
    gcodeState: str = 'IDLE'        # IDLE / PREPARE / RUNNING / PAUSE / FINISH / FAILED
    progress: int = 0
    remainingMin: int | None = None
    layer: int | None = None
    totalLayers: int | None = None
    nozzle: float | None = None
    bed: float | None = None
    jobName: str | None = None
    firmware: str | None = None
    chamberLight: str | None = None
    ams: list[dict] = field(default_factory=list)   # {slot, hex, material, remain}
    hms: list[dict] = field(default_factory=list)   # {code, severity, text}

    def dict(self):
        return {k: v for k, v in self.__dict__.items()}


class PrinterDriver(ABC):
    def __init__(self, cfg: dict, on_change: Callable[['PrinterDriver'], None]):
        self.id, self.name, self.serial = cfg['id'], cfg.get('name', ''), cfg.get('serial', '')
        self.cfg = cfg
        self.on_change = on_change
        self.t = Telemetry()

    @abstractmethod
    def connect(self) -> None: ...
    @abstractmethod
    def close(self) -> None: ...
    @abstractmethod
    def upload(self, local_path: str, remote_name: str) -> None: ...
    @abstractmethod
    def start(self, remote_name: str, job_name: str, ams_mapping: list[int], sliced: bool) -> None: ...
    @abstractmethod
    def pause(self) -> None: ...
    @abstractmethod
    def resume(self) -> None: ...
    @abstractmethod
    def stop(self) -> None: ...

    def telemetry(self) -> dict:
        return self.t.dict()
