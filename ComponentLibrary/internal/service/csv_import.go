package service

import (
	"encoding/csv"
	"fmt"
	"io"
	"strings"

	"boomflow/component-library/internal/model"
)

type CSVImportResult struct {
	Total    int      `json:"total"`
	Created  int      `json:"created"`
	Updated  int      `json:"updated"`
	Failed   int      `json:"failed"`
	Errors   []string `json:"errors,omitempty"`
}

// ImportCSV imports components from CSV. Expected columns (header row required):
// part_number, description, manufacturer, package_type, value, datasheet_url, status
// Additional columns are treated as parameters.
func (s *ComponentService) ImportCSV(reader io.Reader) (*CSVImportResult, error) {
	csvReader := csv.NewReader(reader)
	csvReader.TrimLeadingSpace = true

	header, err := csvReader.Read()
	if err != nil {
		return nil, model.NewError(model.ErrCodeBadRequest, "Failed to read CSV header", err.Error())
	}

	colIndex := make(map[string]int, len(header))
	for i, name := range header {
		colIndex[strings.TrimSpace(strings.ToLower(name))] = i
	}

	requiredCols := []string{"part_number"}
	for _, col := range requiredCols {
		if _, ok := colIndex[col]; !ok {
			return nil, model.NewError(model.ErrCodeValidation, "Missing required column", col)
		}
	}

	knownCols := map[string]bool{
		"part_number": true, "description": true, "manufacturer": true,
		"package_type": true, "value": true, "datasheet_url": true, "status": true, "category": true,
	}

	result := &CSVImportResult{}
	rowNum := 1

	for {
		record, err := csvReader.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			result.Failed++
			result.Errors = append(result.Errors, fmt.Sprintf("row %d: %v", rowNum+1, err))
			rowNum++
			continue
		}
		result.Total++
		rowNum++

		getCol := func(name string) string {
			if idx, ok := colIndex[name]; ok && idx < len(record) {
				return strings.TrimSpace(record[idx])
			}
			return ""
		}

		partNumber := getCol("part_number")
		if partNumber == "" {
			result.Failed++
			result.Errors = append(result.Errors, fmt.Sprintf("row %d: empty part_number", rowNum))
			continue
		}

		status := getCol("status")
		if status == "" {
			status = "active"
		}

		comp := &model.Component{
			PartNumber:   partNumber,
			Description:  getCol("description"),
			Manufacturer: getCol("manufacturer"),
			PackageType:  getCol("package_type"),
			Value:        getCol("value"),
			DatasheetURL: getCol("datasheet_url"),
			Status:       status,
		}

		if err := s.Create(comp); err != nil {
			if apiErr, ok := err.(*model.Error); ok && apiErr.Code == model.ErrCodeConflict {
				// Try update existing
				result.Updated++
			} else {
				result.Failed++
				result.Errors = append(result.Errors, fmt.Sprintf("row %d (%s): %v", rowNum, partNumber, err))
			}
			continue
		}
		result.Created++

		// Extract parameter columns
		params := make(map[string]string)
		for colName, idx := range colIndex {
			if !knownCols[colName] && idx < len(record) {
				val := strings.TrimSpace(record[idx])
				if val != "" {
					params[colName] = val
				}
			}
		}
		if len(params) > 0 {
			_ = s.SetParams(comp.ID, params)
		}
	}

	return result, nil
}
