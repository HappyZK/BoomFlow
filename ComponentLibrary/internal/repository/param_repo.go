package repository

import (
	"database/sql"

	"boomflow/component-library/internal/model"
)

type ParamRepo struct {
	db *sql.DB
}

func NewParamRepo(db *sql.DB) *ParamRepo {
	return &ParamRepo{db: db}
}

func (r *ParamRepo) ListByComponent(componentID int64) ([]model.ComponentParam, error) {
	rows, err := r.db.Query(
		"SELECT id, component_id, param_name, param_value FROM component_params WHERE component_id = ? ORDER BY param_name",
		componentID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var items []model.ComponentParam
	for rows.Next() {
		var p model.ComponentParam
		if err := rows.Scan(&p.ID, &p.ComponentID, &p.ParamName, &p.ParamValue); err != nil {
			return nil, err
		}
		items = append(items, p)
	}
	return items, rows.Err()
}

func (r *ParamRepo) AsMap(componentID int64) (map[string]string, error) {
	params, err := r.ListByComponent(componentID)
	if err != nil {
		return nil, err
	}
	m := make(map[string]string, len(params))
	for _, p := range params {
		m[p.ParamName] = p.ParamValue
	}
	return m, nil
}

func (r *ParamRepo) SetBatch(componentID int64, params map[string]string) error {
	tx, err := r.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()

	if _, err := tx.Exec("DELETE FROM component_params WHERE component_id = ?", componentID); err != nil {
		return err
	}
	if len(params) == 0 {
		return tx.Commit()
	}
	stmt, err := tx.Prepare("INSERT INTO component_params (component_id, param_name, param_value) VALUES (?, ?, ?)")
	if err != nil {
		return err
	}
	defer stmt.Close()

	for name, value := range params {
		if _, err := stmt.Exec(componentID, name, value); err != nil {
			return err
		}
	}
	return tx.Commit()
}
