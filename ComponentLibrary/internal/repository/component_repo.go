package repository

import (
	"database/sql"
	"fmt"
	"strings"

	"boomflow/component-library/internal/model"
)

type ComponentRepo struct {
	db *sql.DB
}

func NewComponentRepo(db *sql.DB) *ComponentRepo {
	return &ComponentRepo{db: db}
}

func (r *ComponentRepo) Search(params model.SearchParams) (*model.SearchResult, error) {
	var conditions []string
	var args []any

	if params.Query != "" {
		conditions = append(conditions, "MATCH(part_number, description, manufacturer, package_type, value) AGAINST(? IN BOOLEAN MODE)")
		args = append(args, params.Query)
	}
	if params.CategoryID != nil {
		conditions = append(conditions, "c.category_id = ?")
		args = append(args, *params.CategoryID)
	}
	if params.Manufacturer != "" {
		conditions = append(conditions, "c.manufacturer = ?")
		args = append(args, params.Manufacturer)
	}
	if params.Status != "" {
		conditions = append(conditions, "c.status = ?")
		args = append(args, params.Status)
	}

	where := ""
	if len(conditions) > 0 {
		where = "WHERE " + strings.Join(conditions, " AND ")
	}

	// Count
	countSQL := fmt.Sprintf("SELECT COUNT(*) FROM components c %s", where)
	var total int64
	if err := r.db.QueryRow(countSQL, args...).Scan(&total); err != nil {
		return nil, err
	}

	// Paginate
	if params.Page < 1 {
		params.Page = 1
	}
	if params.PerPage < 1 || params.PerPage > 100 {
		params.PerPage = 20
	}
	offset := (params.Page - 1) * params.PerPage

	querySQL := fmt.Sprintf(`
		SELECT c.id, c.part_number, c.description, c.category_id, c.manufacturer,
		       c.package_type, c.value, c.datasheet_url, c.status, c.created_at, c.updated_at
		FROM components c %s
		ORDER BY c.updated_at DESC
		LIMIT ? OFFSET ?
	`, where)

	queryArgs := append(args, params.PerPage, offset)
	rows, err := r.db.Query(querySQL, queryArgs...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var items []model.Component
	for rows.Next() {
		comp, err := scanComponent(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, comp)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return &model.SearchResult{
		Items:   items,
		Total:   total,
		Page:    params.Page,
		PerPage: params.PerPage,
	}, nil
}

func (r *ComponentRepo) GetByID(id int64) (*model.Component, error) {
	row := r.db.QueryRow(`
		SELECT c.id, c.part_number, c.description, c.category_id, c.manufacturer,
		       c.package_type, c.value, c.datasheet_url, c.status, c.created_at, c.updated_at
		FROM components c WHERE c.id = ?
	`, id)

	comp := &model.Component{}
	err := row.Scan(&comp.ID, &comp.PartNumber, &comp.Description, &comp.CategoryID,
		&comp.Manufacturer, &comp.PackageType, &comp.Value, &comp.DatasheetURL,
		&comp.Status, &comp.CreatedAt, &comp.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return comp, nil
}

func (r *ComponentRepo) Create(c *model.Component) error {
	result, err := r.db.Exec(`
		INSERT INTO components (part_number, description, category_id, manufacturer, package_type, value, datasheet_url, status)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
	`, c.PartNumber, c.Description, c.CategoryID, c.Manufacturer, c.PackageType, c.Value, c.DatasheetURL, c.Status)
	if err != nil {
		return err
	}
	c.ID, _ = result.LastInsertId()
	return nil
}

func (r *ComponentRepo) Update(c *model.Component) error {
	_, err := r.db.Exec(`
		UPDATE components SET part_number = ?, description = ?, category_id = ?,
		       manufacturer = ?, package_type = ?, value = ?, datasheet_url = ?, status = ?
		WHERE id = ?
	`, c.PartNumber, c.Description, c.CategoryID, c.Manufacturer, c.PackageType,
		c.Value, c.DatasheetURL, c.Status, c.ID)
	return err
}

func (r *ComponentRepo) Delete(id int64) error {
	_, err := r.db.Exec("DELETE FROM components WHERE id = ?", id)
	return err
}

func scanComponent(rows *sql.Rows) (model.Component, error) {
	var c model.Component
	err := rows.Scan(&c.ID, &c.PartNumber, &c.Description, &c.CategoryID,
		&c.Manufacturer, &c.PackageType, &c.Value, &c.DatasheetURL,
		&c.Status, &c.CreatedAt, &c.UpdatedAt)
	return c, err
}
