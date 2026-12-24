import { DatabaseSync } from 'node:sqlite'
import { PanelError } from './reader'

export class PanelWriter {
  private constructor(private db: DatabaseSync) {}

  static open(dbPath: string): PanelWriter {
    const db = new DatabaseSync(dbPath)
    db.exec('PRAGMA foreign_keys = ON')
    db.exec('PRAGMA busy_timeout = 5000')
    return new PanelWriter(db)
  }

  close(): void {
    this.db.close()
  }

  hideCut(shiftId: number): void {
    const result = this.db
      .prepare("UPDATE shifts SET cut_deleted_at = ? WHERE id = ? AND status = 'closed' AND cut_deleted_at IS NULL")
      .run(new Date().toISOString(), shiftId)
    if (Number(result.changes) === 1) return

    const shift = this.db
      .prepare('SELECT status, cut_deleted_at FROM shifts WHERE id = ?')
      .get(shiftId) as { status: string; cut_deleted_at: string | null } | undefined
    if (!shift || shift.cut_deleted_at !== null) throw new PanelError(404, 'Corte no encontrado')
    throw new PanelError(409, 'No se puede ocultar el corte de un turno abierto')
  }

  deleteIncident(incidentId: number): void {
    const result = this.db.prepare('DELETE FROM employee_incidents WHERE id = ?').run(incidentId)
    if (Number(result.changes) === 0) throw new PanelError(404, 'Incidencia no encontrada')
  }
}
