package repository

import (
	"database/sql"

	"boomflow/component-library/internal/model"
)

type CategoryRepo struct {
	db *sql.DB
}

func NewCategoryRepo(db *sql.DB) *CategoryRepo {
	return &CategoryRepo{db: db}
}

func (r *CategoryRepo) List() ([]model.Category, error) {
	rows, err := r.db.Query("SELECT id, name, parent_id, sort_order FROM categories ORDER BY sort_order, name")
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var items []model.Category
	for rows.Next() {
		var c model.Category
		if err := rows.Scan(&c.ID, &c.Name, &c.ParentID, &c.Sort); err != nil {
			return nil, err
		}
		items = append(items, c)
	}
	return items, rows.Err()
}

func (r *CategoryRepo) GetByID(id int64) (*model.Category, error) {
	c := &model.Category{}
	err := r.db.QueryRow("SELECT id, name, parent_id, sort_order FROM categories WHERE id = ?", id).
		Scan(&c.ID, &c.Name, &c.ParentID, &c.Sort)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return c, err
}

func (r *CategoryRepo) Create(c *model.Category) error {
	result, err := r.db.Exec(
		"INSERT INTO categories (name, parent_id, sort_order) VALUES (?, ?, ?)",
		c.Name, c.ParentID, c.Sort,
	)
	if err != nil {
		return err
	}
	c.ID, _ = result.LastInsertId()
	return nil
}

func (r *CategoryRepo) Update(c *model.Category) error {
	_, err := r.db.Exec(
		"UPDATE categories SET name = ?, parent_id = ?, sort_order = ? WHERE id = ?",
		c.Name, c.ParentID, c.Sort, c.ID,
	)
	return err
}

func (r *CategoryRepo) Delete(id int64) error {
	_, err := r.db.Exec("DELETE FROM categories WHERE id = ?", id)
	return err
}
